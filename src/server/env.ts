import { z } from 'zod'
const database = z.object({
  DATABASE_URL: z
    .url()
    .refine(
      (v) =>
        URL.canParse(v) &&
        ['postgres:', 'postgresql:'].includes(new URL(v).protocol)
    )
})
const origin = z
  .url()
  .refine((v) => {
    if (!URL.canParse(v)) return false
    const u = new URL(v)
    return (
      ['http:', 'https:'].includes(u.protocol) &&
      u.pathname === '/' &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    )
  })
  .transform((v) => new URL(v).origin)
// Where sign-in emails go: Brevo's API by default. The API key is sent there,
// so only https is allowed, except to this machine (the e2e suite's stand-in).
const brevoApiUrl = z
  .url()
  .refine((v) => {
    if (!URL.canParse(v)) return false
    const u = new URL(v)
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
    return (
      (u.protocol === 'https:' || (u.protocol === 'http:' && loopback)) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    )
  })
  .transform((v) => v.replace(/\/+$/, ''))
  .default('https://api.brevo.com/v3')
function parse<T>(
  schema: z.ZodType<T>,
  env: Record<string, string | undefined>
): T {
  const result = schema.safeParse(env)
  if (!result.success)
    throw new Error(
      'Invalid environment variables: ' +
        [...new Set(result.error.issues.map((i) => i.path.join('.')))].join(
          ', '
        )
    )
  return result.data
}
export function readDatabaseEnv(env = process.env) {
  return parse(database, env)
}
export function readEnv(env = process.env) {
  const result = parse(
    database.extend({
      APP_ORIGIN: origin,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: z.string().min(32),
      SHINNING_GITHUB_TOKEN: z.string().trim().optional(),
      BREVO_API_KEY: z.string().min(1),
      BREVO_API_URL: brevoApiUrl,
      AUTH_EMAIL_FROM: z.email(),
      AUTH_EMAIL_DAILY_LIMIT: z.coerce.number().int().min(1).max(300),
      AUTH_ALLOWED_EMAILS: z
        .string()
        .min(1)
        .transform((s) =>
          s
            .split(',')
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean)
        )
        .pipe(z.array(z.email()).min(1)),
      PORT: z.coerce.number().int().min(1).max(65535).default(4321),
      // Baked into release images; deploy acceptance compares it with the
      // image's OCI revision label.
      SHINNING_REVISION: z
        .string()
        .regex(/^([0-9a-f]{40}|unknown)$/)
        .default('unknown'),
      NODE_ENV: z
        .enum(['development', 'production', 'test'])
        .default('development')
    }),
    env
  )
  if (result.APP_ORIGIN !== result.BETTER_AUTH_URL)
    throw new Error('APP_ORIGIN must equal BETTER_AUTH_URL')
  if (
    result.NODE_ENV === 'production' &&
    !result.APP_ORIGIN.startsWith('https://')
  )
    throw new Error('APP_ORIGIN must use https in production')
  return result
}
