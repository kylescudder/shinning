import { join, normalize } from 'node:path'
import { readEnv } from '../src/server/env'
import { createHealthCheck, healthResponse } from '../src/server/health'
const env = readEnv()
const revision = env.SHINNING_REVISION
const checkHealth = createHealthCheck(env.DATABASE_URL)
const clientDirectory = join(import.meta.dir, '../dist/client')
const entry = '../dist/server/server.js'
const { default: app } = (await import(entry)) as {
  default: { fetch: (r: Request) => Promise<Response> }
}
export default {
  port: env.PORT,
  hostname: '0.0.0.0',
  async fetch(request: Request) {
    const path = new URL(request.url).pathname
    let response: Response | undefined
    // Served before the app, so readiness doesn't depend on auth or rendering.
    if (path === '/healthz')
      response =
        request.method === 'GET'
          ? await healthResponse(checkHealth, revision)
          : new Response(null, { status: 405, headers: { Allow: 'GET' } })
    if (!response && request.method === 'GET' && path !== '/') {
      try {
        const filePath = normalize(
          join(clientDirectory, decodeURIComponent(path))
        )
        if (filePath.startsWith(clientDirectory + '/')) {
          const file = Bun.file(filePath)
          if (await file.exists()) response = new Response(file)
        }
      } catch {
        /* The router handles malformed paths. */
      }
    }
    response ??= await app.fetch(request)
    response.headers.set(
      'Cache-Control',
      path.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-store'
    )
    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set('Referrer-Policy', 'same-origin')
    response.headers.set('X-Shinning-Revision', revision)
    return response
  }
}
