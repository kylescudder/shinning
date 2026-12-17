// Shared setup for the database integration tests (not a test file itself).
// The real Better Auth instance and handlers run against the disposable
// database `bun run test` provides; only the email senders are replaced, so
// tests can read the codes and links that would have been sent.
import { randomUUID } from 'node:crypto'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { expect } from 'bun:test'
import * as schema from '../src/server/schema'
import { createShinningAuth } from '../src/server/auth-factory'
import { createProjectHandler } from '../src/server/project-handler'
import { createProfileHandler } from '../src/server/profile-handler'

if (!process.env.TEST_DATABASE_URL)
  throw new Error('Use bun run test to provision a disposable database.')

export const sql = postgres(process.env.TEST_DATABASE_URL, {
  max: 2,
  onnotice: () => {}
})
export const db = drizzle(sql, { schema })
export const origin = 'http://localhost:4321'
export const secret = 'shinning-integration-test-secret-32-characters'

/** Settles a lazy postgres.js query (or any promise) to its error, if any. */
export async function failure(run: () => Promise<unknown>) {
  try {
    await run()
  } catch (error) {
    return error as Error
  }
  return undefined
}

export const cookieFrom = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ')

/** A fresh allowlisted address with its own auth instance and handlers. */
export function account(created: string[]) {
  const email = `integration-${randomUUID()}@example.test`
  const allowed = [email]
  const codes: string[] = []
  const links: { kind: string; url: string }[] = []
  const auth = createShinningAuth(
    db,
    { baseURL: origin, secret, adminEmails: allowed, dailyEmailLimit: 40 },
    async (_email, otp) => {
      codes.push(otp)
    },
    async (_email, kind, url) => {
      links.push({ kind, url })
    }
  )
  const getSession = (headers: Headers) => auth.api.getSession({ headers })
  const projects = createProjectHandler(db, {
    origin,
    allowedEmails: allowed,
    getSession
  })
  const profile = createProfileHandler(db, {
    origin,
    adminEmails: allowed,
    getSession
  })
  function request(
    path: string,
    data?: unknown,
    cookie = '',
    headers: Record<string, string> = {}
  ) {
    return auth.handler(
      new Request(origin + '/api/auth' + path, {
        method: data === undefined ? 'GET' : 'POST',
        headers: {
          origin,
          'content-type': 'application/json',
          cookie,
          ...headers
        },
        ...(data === undefined ? {} : { body: JSON.stringify(data) })
      })
    )
  }
  async function signIn() {
    await request('/email-otp/send-verification-otp', {
      email,
      type: 'sign-in'
    })
    const response = await request('/sign-in/email-otp', {
      email,
      otp: codes.at(-1)
    })
    expect(response.status).toBe(200)
    const cookie = cookieFrom(response)
    const session = await getSession(new Headers({ cookie }))
    expect(session?.user.email).toBe(email)
    created.push(session!.user.id)
    return { cookie, id: session!.user.id }
  }
  /** A request to the inventory API, as the app's own pages make it. */
  function inventory(
    cookie: string,
    method = 'GET',
    tail = '',
    data?: unknown
  ) {
    return projects(
      new Request(origin + '/api/projects' + tail, {
        method,
        headers: { origin, cookie, 'content-type': 'application/json' },
        ...(data === undefined ? {} : { body: JSON.stringify(data) })
      })
    )
  }
  return {
    email,
    allowed,
    codes,
    links,
    auth,
    request,
    signIn,
    inventory,
    profile
  }
}

export async function removeAccounts(created: string[]) {
  for (const id of created) await sql`DELETE FROM auth_user WHERE id = ${id}`
}
