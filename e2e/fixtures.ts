// Shared browser-test helpers. Specs import `test` and `expect` from here,
// never from @playwright/test, so every test gets the `fresh` auto fixture.
import {
  test as base,
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo
} from '@playwright/test'
import { randomBytes } from 'node:crypto'
import postgres from 'postgres'

type Account = { email: string; password: string }
type Accounts = {
  /** Allowlisted; globalSetup's stored session (the default `page`). */
  owner: Account
  /** Allowlisted; signs in with its own sessions. */
  other: Account
  /** Verified with a password, but not on AUTH_ALLOWED_EMAILS. */
  outsider: Account
  /** Allowlisted addresses with no account yet, per Playwright project. */
  newcomers: Record<string, { code: string; link: string }>
  /** Neither allowlisted nor an account. */
  unlisted: string
}

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is set by bun run test:e2e.`)
  return value
}

export const accounts = JSON.parse(required('E2E_ACCOUNTS')) as Accounts
export const origin = required('E2E_BASE_URL')
/** A random password that belongs to no account. */
export const wrongPassword = () => randomBytes(18).toString('base64url')

export function newcomers(info: TestInfo) {
  const found = accounts.newcomers[info.project.name]
  if (!found)
    throw new Error(`Add ${info.project.name} to PROJECTS in e2e/run.ts.`)
  return found
}

// The throwaway database that bun run test:e2e created. Tests use it only to
// arrange state the UI cannot (an expired session, a revoked address, an
// unavailable table); every behaviour under test goes through the app.
export async function withDatabase<T>(
  action: (sql: postgres.Sql) => Promise<T>
) {
  const sql = postgres(required('E2E_DATABASE_URL'), {
    max: 1,
    connect_timeout: 2,
    onnotice: () => {}
  })
  try {
    return await action(sql)
  } finally {
    await sql.end()
  }
}

// The Brevo stand-in started by e2e/run.ts (e2e/brevo.ts).
const brevoControl = `http://127.0.0.1:${required('E2E_BREVO_PORT')}/control`
export type SentEmail = {
  to: string
  subject: string
  text: string
  html: string
}
export const mail = {
  inbox: async (request: APIRequestContext, to: string) =>
    (
      (await (await request.get(brevoControl, { params: { to } })).json()) as {
        messages: SentEmail[]
      }
    ).messages,
  /** Waits for the next message to `to` after `count` earlier ones. */
  async next(request: APIRequestContext, to: string, count = 0) {
    let messages: SentEmail[] = []
    await expect
      .poll(async () => (messages = await mail.inbox(request, to)).length, {
        message: `an email to ${to}`
      })
      .toBeGreaterThan(count)
    return messages[count]
  },
  fail: async (request: APIRequestContext, fail: boolean) =>
    expect(await request.post(brevoControl, { data: { fail } })).toBeOK()
}

/** The project rows owned by an account, straight from the database. */
export const ownerProjects = (sql: postgres.Sql, email: string) =>
  sql<{ id: string; name: string; version: number }[]>`
    SELECT p.id, p.name, p.version FROM project p
    JOIN auth_user u ON u.id = p.owner_id
    WHERE u.email = ${email} ORDER BY p.name`

// The sign-in forms are rendered on the server and only take typing once React
// has hydrated them; hydration clears anything typed before.
export const formReady = (page: Page) => page.waitForLoadState('networkidle')

/** Signs in through the real password form and waits for the directory. */
export async function signIn(page: Page, account: Account, path = '/') {
  await page.goto('/auth/sign-in?redirectTo=' + encodeURIComponent(path))
  await formReady(page)
  await page.getByRole('textbox', { name: 'Email' }).fill(account.email)
  await page.getByRole('textbox', { name: 'Password' }).fill(account.password)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page).toHaveURL(new URL(path, origin).href)
}

/** A new signed-out browser context in this project's viewport and device. */
export async function signedOutContext(browser: Browser, info: TestInfo) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } =
    info.project.use
  return browser.newContext({
    baseURL: origin,
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile,
    hasTouch,
    storageState: { cookies: [], origins: [] }
  })
}

export const sessionCookie = async (context: BrowserContext) =>
  (await context.cookies()).find(
    (cookie) => cookie.name === 'shinning-auth.session_token'
  )

/** Same-origin JSON request headers, as the app's own pages send them. */
export const sameSite = { origin }

/** Creates a project through the app's API as the page's account. */
export async function createProject(
  page: Page,
  input: Partial<Record<string, unknown>> & { name: string }
) {
  const response = await page.request.post('/api/projects', {
    headers: sameSite,
    data: {
      description: '',
      category: 'website',
      repository: null,
      tunnelUrl: null,
      hosting: 'Herman',
      notes: '',
      resources: [],
      domains: [],
      ...input
    }
  })
  expect(response.status()).toBe(201)
  return ((await response.json()) as { id: string }).id
}

export const test = base.extend<{ fresh: void }>({
  // Every test starts with an empty inventory for the owner and a fresh auth
  // budget, whatever ran before it in this or another project. The budgets
  // themselves are covered by server/session.test.ts and server/auth.test.ts.
  fresh: [
    // Playwright reads fixture dependencies from this (empty) pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await withDatabase(async (sql) => {
        await sql`TRUNCATE auth_rate_limit, auth_email_limit`
        await sql`DELETE FROM project WHERE owner_id IN
          (SELECT id FROM auth_user WHERE email IN (${accounts.owner.email}, ${accounts.other.email}))`
        await sql`UPDATE auth_user SET email_verified = true
          WHERE email IN (${accounts.owner.email}, ${accounts.other.email})`
        expect(await ownerProjects(sql, accounts.owner.email)).toEqual([])
      })
      await use()
    },
    { auto: true }
  ]
})
export { expect }
