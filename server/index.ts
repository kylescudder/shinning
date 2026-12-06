import { join, normalize } from 'node:path'
import { readEnv } from '../src/server/env'
const env = readEnv()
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
    if (request.method === 'GET' && path !== '/') {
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
    return response
  }
}
