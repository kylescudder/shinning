import '@tanstack/react-start/server-only'
import { db } from './db'
import { readEnv } from './env'
import { createShinningAuth } from './auth-factory'
import { sendLinkEmail, sendLoginEmail } from './auth-email'

let instance: ReturnType<typeof createShinningAuth> | undefined

export function getBetterAuth() {
  if (instance) return instance
  const env = readEnv()
  instance = createShinningAuth(
    db,
    {
      baseURL: env.BETTER_AUTH_URL,
      secret: env.BETTER_AUTH_SECRET,
      adminEmails: env.AUTH_ALLOWED_EMAILS,
      dailyEmailLimit: env.AUTH_EMAIL_DAILY_LIMIT
    },
    (email, otp) =>
      sendLoginEmail(
        {
          apiKey: env.BREVO_API_KEY,
          from: env.AUTH_EMAIL_FROM,
          apiUrl: env.BREVO_API_URL
        },
        new URL(env.BETTER_AUTH_URL).origin,
        email,
        otp
      ),
    (email, kind, url) =>
      sendLinkEmail(
        {
          apiKey: env.BREVO_API_KEY,
          from: env.AUTH_EMAIL_FROM,
          apiUrl: env.BREVO_API_URL
        },
        new URL(env.BETTER_AUTH_URL).origin,
        email,
        kind,
        url
      )
  )
  return instance
}
