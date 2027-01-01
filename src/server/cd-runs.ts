import { z } from 'zod'

const workflowList = z.object({
  workflows: z.array(
    z.object({ id: z.int().positive(), name: z.string(), path: z.string() })
  )
})
const run = z.object({
  id: z.int().positive(),
  run_number: z.int(),
  event: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  created_at: z.iso.datetime()
})
const recentRuns = z.object({
  workflow_runs: z.array(
    run.extend({ name: z.string().nullable(), path: z.string() })
  )
})
const sha = z.string().regex(/^[\da-f]{40}$/i)
const runList = z.object({
  workflow_runs: z.array(
    run.extend({
      run_attempt: z.int(),
      head_sha: sha,
      head_branch: z.string().nullable(),
      display_title: z.string()
    })
  )
})

const deploymentList = z.array(
  z.object({
    id: z.int().positive(),
    environment: z.string(),
    sha
  })
)
const statusList = z.array(
  z.object({
    state: z.string(),
    log_url: z.string().nullish()
  })
)

export type GitHubOptions = {
  token?: string
  request?: (url: string, options: RequestInit) => Promise<Response>
}

export class GitHubError extends Error {}

function githubReader(repo: string, { token, request = fetch }: GitHubOptions) {
  const signal = AbortSignal.timeout(10000)
  return async function get<T>(path: string, schema: z.ZodType<T>) {
    const response = await request(
      `https://api.github.com/repos/${repo}/${path}`,
      {
        signal,
        redirect: 'error',
        headers: {
          Accept: 'application/vnd.github+json',
          ...(token && { Authorization: `Bearer ${token}` })
        }
      }
    )
    if (
      response.status === 429 ||
      (response.headers.get('x-ratelimit-remaining') === '0' && !response.ok)
    )
      throw new GitHubError('GitHub’s rate limit was reached. Try again later.')
    if ([401, 403, 404].includes(response.status))
      throw new GitHubError(
        'GitHub Actions is unavailable. Check the repository URL and server access.'
      )
    if (!response.ok)
      throw new GitHubError('GitHub could not load CD runs. Try again later.')
    return schema.parse(await response.json())
  }
}

function deliveryWorkflow({
  name,
  path
}: {
  name: string | null
  path: string
}) {
  return /\b(cd|deploy(?:ment)?s?|release)\b/i.test(
    `${name ?? ''} ${path.split('/').at(-1)}`.replaceAll('_', ' ')
  )
}

export async function loadLatestCdRun(
  repo: string,
  options: GitHubOptions = {}
) {
  const get = githubReader(repo, options)
  const { workflow_runs: runs } = await get(
    'actions/runs?per_page=30',
    recentRuns
  )
  const latest = runs
    .filter((r) => !r.event.startsWith('pull_request') && deliveryWorkflow(r))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)[0]
  if (latest)
    return {
      name: latest.name ?? latest.path,
      number: latest.run_number,
      status: latest.conclusion ?? latest.status
    }
  // Busy repositories may have a whole page of CI checks since the last release.
  if (runs.length === 30) return (await loadWorkflows(get)).latest
  return null
}

async function loadWorkflows(get: ReturnType<typeof githubReader>) {
  const list = await get('actions/workflows?per_page=100', workflowList)
  const matches = list.workflows.filter(deliveryWorkflow)
  const workflows = await Promise.all(
    matches.slice(0, 6).map(async ({ id, name }) => {
      const data = await get(
        `actions/workflows/${id}/runs?per_page=20`,
        runList
      )
      const runs = data.workflow_runs
        .filter((run) => !run.event.startsWith('pull_request'))
        .sort((a, b) => b.run_number - a.run_number)
        .slice(0, 10)
        .map((run) => ({
          id: run.id,
          number: run.run_number,
          attempt: run.run_attempt,
          title: run.display_title,
          branch: run.head_branch,
          sha: run.head_sha,
          status: run.conclusion ?? run.status,
          created: run.created_at
        }))
      return { id, name, runs }
    })
  )
  workflows.sort(
    (a, b) =>
      (b.runs[0]?.created ?? '').localeCompare(a.runs[0]?.created ?? '') ||
      (b.runs[0]?.id ?? 0) - (a.runs[0]?.id ?? 0)
  )
  const first = workflows[0]
  const newest = first?.runs[0]
  const latest = newest
    ? { name: first.name, number: newest.number, status: newest.status }
    : null
  return { workflows, latest, truncated: matches.length > workflows.length }
}

export async function loadCdRuns(repo: string, options: GitHubOptions = {}) {
  const get = githubReader(repo, options)
  // A green workflow may have skipped deployment. Only associate a specific
  // run when GitHub's deployment log points at it, even on repeated SHAs.
  async function production() {
    const recent = await get('deployments?per_page=30', deploymentList)
    const candidates = recent
      .filter((d) => /(^|[-_ ])prod(uction)?($|[-_ ])/i.test(d.environment))
      .slice(0, 5)
    const result: { environment: string; sha: string; runId: number | null }[] =
      []
    for (const { id, environment, sha } of candidates) {
      if (result.some((d) => d.environment === environment)) continue
      const [status] = await get(
        `deployments/${id}/statuses?per_page=1`,
        statusList
      )
      if (status?.state !== 'success') continue
      const prefix = `https://github.com/${repo}/actions/runs/`.toLowerCase()
      const log = status.log_url?.toLowerCase()
      const runId = log?.startsWith(prefix)
        ? Number(log.slice(prefix.length).split('/')[0])
        : null
      result.push({ environment, sha, runId: runId || null })
    }
    return result
  }

  const { workflows, latest, truncated } = await loadWorkflows(get)
  const deployments = workflows.length
    ? await production().catch(() => null)
    : []
  return { workflows, deployments, latest, truncated }
}
