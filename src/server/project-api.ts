import '@tanstack/react-start/server-only'
import { db } from './db'
import { readEnv } from './env'
import { getBetterAuth } from './auth'
import { createProjectHandler } from './project-handler'
export function handleProjects(request: Request) {
  const env = readEnv()
  return createProjectHandler(db, {
    origin: env.APP_ORIGIN,
    allowedEmails: env.AUTH_ALLOWED_EMAILS,
    getSession: (headers) => getBetterAuth().api.getSession({ headers })
  })(request)
}
