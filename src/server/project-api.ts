import '@tanstack/react-start/server-only'
import { db } from './db'
import { readEnv } from './env'
import { getBetterAuth } from './auth'
import { createProjectHandler } from './project-handler'
export function handleProjects(request: Request) {
  const env = readEnv()
  const testPort =
    env.NODE_ENV === 'test' && Number(process.env.E2E_GITHUB_PORT)
  return createProjectHandler(db, {
    github: testPort
      ? {
          request: (url, options) =>
            fetch(
              url.replace(
                'https://api.github.com',
                `http://127.0.0.1:${testPort}`
              ),
              options
            )
        }
      : { token: env.SHINNING_GITHUB_TOKEN },
    tunnelUrls: env.CLOUDFLARE_TUNNEL_URLS,
    origin: env.APP_ORIGIN,
    allowedEmails: env.AUTH_ALLOWED_EMAILS,
    getSession: (headers) => getBetterAuth().api.getSession({ headers })
  })(request)
}
