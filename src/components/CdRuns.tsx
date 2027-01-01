import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { githubRepository, type Project } from '@/lib/project'
import type { loadCdRuns } from '@/server/cd-runs'

type History = Awaited<ReturnType<typeof loadCdRuns>>
type Latest = History['latest']
const latestKey = (id: string, repo: string) => ['cd-runs', id, repo, 'latest']
const labels: Record<string, string> = {
  success: 'Passed',
  failure: 'Failed',
  timed_out: 'Timed out',
  cancelled: 'Cancelled',
  action_required: 'Action required',
  in_progress: 'In progress',
  startup_failure: 'Failed to start'
}
const failed = (status: string) =>
  ['failure', 'timed_out', 'startup_failure'].includes(status)
const date = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short'
})

export function CdRuns({ project }: { project: Project }) {
  const repo = githubRepository(project.repository)
  if (!repo) return null
  return <RunDisclosure key={repo} id={project.id} repo={repo} />
}

function RunDisclosure({ id, repo }: { id: string; repo: string }) {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(false)
  const ref = useRef<HTMLDetailsElement>(null)
  // Every check counts towards GitHub's rate limit, so a card waits until it
  // is about to scroll into view.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        setSeen(true)
        observer.disconnect()
      },
      { rootMargin: '200px' }
    )
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  const latest = useQuery({
    queryKey: latestKey(id, repo),
    queryFn: () =>
      api<Latest>(`/api/projects/${encodeURIComponent(id)}/cd-runs?latest=1`),
    enabled: seen,
    retry: false,
    staleTime: 5 * 60_000
  })
  return (
    <details
      ref={ref}
      className='cd-runs'
      aria-label='CD runs'
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className='cd-summary'>
          <span>CD runs</span>
          <LatestRun
            latest={latest.data}
            unavailable={latest.isError && !latest.isFetching}
          />
        </span>
      </summary>
      {open && <HistoryPanel id={id} repo={repo} />}
    </details>
  )
}

function LatestRun({
  latest,
  unavailable
}: {
  latest: Latest | undefined
  unavailable: boolean
}) {
  // A failed check must not leave an old result looking current.
  if (unavailable) return <small>Status unavailable</small>
  if (latest === undefined) return <small>Checking…</small>
  if (!latest) return <small>No runs found</small>
  return (
    <>
      <small>
        {latest.name} #{latest.number}
      </small>
      <RunStatus status={latest.status} />
    </>
  )
}

function RunStatus({ status }: { status: string }) {
  return (
    <span
      className={`cd-status ${failed(status) ? 'failed' : status === 'success' ? 'passed' : ''}`}
    >
      {labels[status] ?? status.replaceAll('_', ' ')}
    </span>
  )
}

function HistoryPanel({ id, repo }: { id: string; repo: string }) {
  const client = useQueryClient()
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['cd-runs', id, repo, 'history'],
    queryFn: async () => {
      const history = await api<History>(
        `/api/projects/${encodeURIComponent(id)}/cd-runs`
      )
      client.setQueryData<Latest>(latestKey(id, repo), history.latest)
      return history
    },
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0
  })
  const actions = `https://github.com/${repo}/actions`
  return (
    <>
      <div className='cd-tools'>
        <a href={actions} target='_blank' rel='noopener noreferrer'>
          GitHub Actions ↗
        </a>
        <button
          type='button'
          className='text-button'
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          {isFetching ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {error ? (
        <p role='alert'>{error.message}</p>
      ) : (
        data && (
          <>
            <Production history={data} />
            {data.workflows.map((workflow) => (
              <Workflow
                key={workflow.id}
                workflow={workflow}
                deployments={data.deployments}
                actions={actions}
              />
            ))}
            {data.truncated && (
              <p>
                Showing six workflows. Open GitHub Actions for the full list.
              </p>
            )}
          </>
        )
      )}
    </>
  )
}

function Production({ history }: { history: History }) {
  const { workflows, deployments } = history
  if (!workflows.length) return <p>No CD, deploy or release workflows found.</p>
  if (!deployments) return <p>GitHub deployment status unavailable.</p>
  if (!deployments.length)
    return <p>No recent successful production deployment found on GitHub.</p>
  return (
    <div className='cd-production'>
      {deployments.map((d) => {
        const workflow = workflows.find((w) =>
          w.runs.some((r) => r.id === d.runId && r.sha === d.sha)
        )
        const index = workflow?.runs.findIndex((r) => r.id === d.runId)
        return (
          <div key={d.environment}>
            <span>
              GitHub · <strong>{d.environment}</strong> ·{' '}
              {workflow && index !== undefined && (
                <>
                  {workflow.name} #{workflow.runs[index].number} ·{' '}
                </>
              )}
              <code>{d.sha.slice(0, 7)}</code>
            </span>
            {index !== undefined && (
              <strong>
                {index === 0
                  ? 'Matches latest run'
                  : `${index} newer ${index === 1 ? 'run' : 'runs'}`}
              </strong>
            )}
          </div>
        )
      })}
    </div>
  )
}

function Workflow({
  workflow,
  deployments,
  actions
}: {
  workflow: History['workflows'][number]
  deployments: History['deployments']
  actions: string
}) {
  const { name, runs } = workflow
  const failures = runs.filter((r) => failed(r.status)).length
  return (
    <section className='cd-workflow'>
      <div className='cd-heading'>
        <h3>{name}</h3>
        <span>
          {runs.length} {runs.length === 1 ? 'run' : 'runs'}
        </span>
        {!!failures && <strong>{failures} failed</strong>}
      </div>
      <ol>
        {runs.map((run, i) => {
          const environments = deployments?.filter(
            (d) => d.runId === run.id && d.sha === run.sha
          )
          return (
            <li key={run.id}>
              <RunStatus status={run.status} />
              <div className='cd-info'>
                <div className='cd-title'>
                  <a
                    href={`${actions}/runs/${run.id}`}
                    target='_blank'
                    rel='noopener noreferrer'
                  >
                    #{run.number} {run.title}
                  </a>
                  {i === 0 && <strong className='cd-latest'>Latest</strong>}
                  {environments?.map((d) => (
                    <strong key={d.environment}>{d.environment}</strong>
                  ))}
                </div>
                <div>
                  {run.branch && <>{run.branch} · </>}
                  <code title={run.sha}>{run.sha.slice(0, 7)}</code>
                  {run.attempt > 1 && <> · Attempt {run.attempt}</>}
                </div>
              </div>
              <time dateTime={run.created}>
                {date.format(new Date(run.created))}
              </time>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
