// Loopback stand-in for GitHub's REST API. The real server still looks up
// each repository from the signed-in user's project.
export function startFakeGitHub() {
  const sha = 'efa3b9c'.padEnd(40, '0')
  return Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
      const path = new URL(request.url).pathname
      if (path === '/repos/example/empty/actions/workflows')
        return Response.json({ workflows: [] })
      if (path === '/repos/example/empty/actions/runs')
        return Response.json({ workflow_runs: [] })
      const current = path.startsWith('/repos/example/current/')
      if (!current && !path.startsWith('/repos/example/garden/'))
        return new Response('private provider error', { status: 404 })
      if (path.endsWith('/actions/workflows'))
        return Response.json({
          workflows: [
            { id: 7, name: 'Release', path: '.github/workflows/release.yml' },
            { id: 8, name: 'CI', path: '.github/workflows/check.yml' }
          ]
        })
      const recent = path.endsWith('/actions/runs')
      if (recent || path.endsWith('/workflows/7/runs'))
        return Response.json({
          workflow_runs: [
            [
              current ? 'success' : 'failure',
              'Fix the search results',
              '101f46c'
            ],
            ['success', 'Update project links', sha],
            ['failure', 'Add a hostname filter', 'c912aa9'],
            ['cancelled', 'Rebuild navigation', '7f801bd']
          ].map(([conclusion, display_title, commit], i) => ({
            ...(recent && {
              name: 'Release',
              path: '.github/workflows/release.yml'
            }),
            id: 104 - i,
            run_number: 24 - i,
            run_attempt: 1,
            display_title,
            head_sha: commit.padEnd(40, '0'),
            created_at: `2026-12-${24 - i}T10:30:00Z`,
            event: 'push',
            status: 'completed',
            conclusion,
            head_branch: 'main'
          }))
        })
      if (path.endsWith('/deployments'))
        return Response.json([
          {
            id: 14,
            environment: 'production',
            sha: current ? '101f46c'.padEnd(40, '0') : sha
          }
        ])
      if (path.endsWith('/14/statuses'))
        return Response.json([
          {
            state: 'success',
            log_url: current
              ? 'https://github.com/example/current/actions/runs/104/job/12'
              : 'https://github.com/example/garden/actions/runs/103/job/10'
          }
        ])
      return new Response(null, { status: 404 })
    }
  })
}
