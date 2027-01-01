import { githubRepository } from '../src/lib/project'
import { expect, test } from 'bun:test'
import { loadCdRuns, loadLatestCdRun } from '../src/server/cd-runs'

const repo = 'example/garden'
const run = (id: number, conclusion: string | null) => ({
  id,
  run_number: id,
  run_attempt: 1,
  event: 'push',
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  head_sha: String(id).repeat(40),
  head_branch: 'main',
  created_at: `2026-12-0${id}T10:30:00Z`,
  display_title: 'Update site'
})

test('CD history separates delivery workflows, skips PR checks and preserves failures and active runs', async () => {
  const history = await loadCdRuns(repo, {
    request: async (url) => {
      const path = new URL(url).pathname
      if (path === '/repos/example/garden/actions/workflows')
        return Response.json({
          workflows: [
            { id: 1, name: 'CI', path: '.github/workflows/ci.yml' },
            {
              id: 2,
              name: 'Site · Release',
              path: '.github/workflows/site.yml'
            },
            { id: 3, name: 'Publish', path: '.github/workflows/cd.yml' }
          ]
        })
      if (path.endsWith('/2/runs'))
        return Response.json({
          workflow_runs: [
            run(1, 'success'),
            run(3, null),
            run(2, 'failure'),
            { ...run(4, 'success'), event: 'pull_request' }
          ]
        })
      if (path.endsWith('/3/runs'))
        return Response.json({ workflow_runs: [run(5, 'cancelled')] })
      throw new Error('Unexpected path')
    }
  })
  expect(history.workflows.map((w) => w.name)).toEqual([
    'Publish',
    'Site · Release'
  ])
  expect(history.workflows[1].runs.map((r) => [r.number, r.status])).toEqual([
    [3, 'in_progress'],
    [2, 'failure'],
    [1, 'success']
  ])
})

test('a failed deployment leaves the previous successful production run identifiable even on the same commit', async () => {
  const history = await loadCdRuns(repo, {
    request: async (url) => {
      const path = new URL(url).pathname
      if (path.endsWith('/workflows'))
        return Response.json({
          workflows: [{ id: 1, name: 'Deploy', path: 'deploy.yml' }]
        })
      if (path.endsWith('/runs'))
        return Response.json({
          workflow_runs: [
            { ...run(2, 'failure'), head_sha: run(1, null).head_sha },
            run(1, 'success')
          ]
        })
      if (path.endsWith('/deployments'))
        return Response.json(
          [3, 2, 1].map((id) => ({
            id,
            sha: run(1, null).head_sha,
            environment: id === 3 ? 'staging' : 'site-production'
          }))
        )
      if (path.endsWith('/2/statuses'))
        return Response.json([{ state: 'failure' }])
      if (path.endsWith('/1/statuses'))
        return Response.json([
          {
            state: 'success',
            log_url: 'https://github.com/example/garden/actions/runs/1/job/44'
          }
        ])
      throw new Error('Unexpected path')
    }
  })
  expect(history.deployments).toEqual([
    { environment: 'site-production', sha: '1'.repeat(40), runId: 1 }
  ])
})

test('only a GitHub repository URL can supply the owner and repository', () => {
  expect(
    githubRepository('https://github.com/Example/website.co.uk.git/')
  ).toBe('Example/website.co.uk')
  for (const url of [
    null,
    'https://github.com.evil.test/a/b',
    'https://example.test/a/b',
    'https://github.com/a/b/actions',
    'https://github.com/a/%2Fetc',
    'https://github.com/a/..',
    'https://github.com/a/...git'
  ]) {
    expect(githubRepository(url)).toBeNull()
  }
})

test('the card shows the newest delivery run across workflows, ignoring newer checks and pull requests', async () => {
  const requests: string[] = []
  const latest = await loadLatestCdRun(repo, {
    request: async (url) => {
      requests.push(new URL(url).pathname)
      return Response.json({
        workflow_runs: [
          { ...run(4, 'success'), name: 'CI', path: 'ci.yml' },
          {
            ...run(3, 'success'),
            name: 'Release',
            path: 'release.yml',
            event: 'pull_request'
          },
          {
            ...run(1, 'success'),
            run_number: 50,
            name: 'Release',
            path: 'release.yml'
          },
          {
            ...run(2, null),
            name: 'Site',
            path: '.github/workflows/deploy_site.yml'
          }
        ]
      })
    }
  })
  expect(latest).toEqual({ name: 'Site', number: 2, status: 'in_progress' })
  expect(requests).toEqual(['/repos/example/garden/actions/runs'])
})

test('a full page of CI checks does not hide the latest deployment run', async () => {
  const latest = await loadLatestCdRun(repo, {
    request: async (url) => {
      const path = new URL(url).pathname
      if (path.endsWith('/actions/runs'))
        return Response.json({
          workflow_runs: Array.from({ length: 30 }, () => ({
            ...run(5, 'success'),
            name: 'CI',
            path: 'ci.yml'
          }))
        })
      if (path.endsWith('/workflows'))
        return Response.json({
          workflows: [{ id: 1, name: 'Deploy', path: 'deploy.yml' }]
        })
      if (path.endsWith('/1/runs'))
        return Response.json({ workflow_runs: [run(2, 'failure')] })
      throw new Error('Unexpected request')
    }
  })
  expect(latest).toEqual({ name: 'Deploy', number: 2, status: 'failure' })
})
