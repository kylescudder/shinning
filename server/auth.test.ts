import { test, expect, afterAll, beforeEach } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { hashPassword } from 'better-auth/crypto'
import sharp from 'sharp'
import * as schema from '../src/server/schema'
import { createShinningAuth } from '../src/server/auth-factory'
import { createProjectHandler } from '../src/server/project-handler'
import { createProfileHandler } from '../src/server/profile-handler'
import { projectInput } from '../src/lib/project'
import starter from '../src/data/projects.json'
if (!process.env.TEST_DATABASE_URL)
  throw new Error('Use bun run test to provision a disposable database.')
const sql = postgres(process.env.TEST_DATABASE_URL, {
  max: 2,
  onnotice: () => {}
})
const db = drizzle(sql, { schema })
const origin = 'http://localhost:4321'
const secret = 'shinning-integration-test-secret-32-characters'
const password = 'Disposable password 123!'
const created: string[] = []
beforeEach(async () => {
  await sql`TRUNCATE auth_rate_limit, auth_email_limit`
})
afterAll(async () => {
  for (const id of created) await sql`DELETE FROM auth_user WHERE id=${id}`
  await sql.end()
})
function fixture() {
  const email = `integration-${randomUUID()}@example.test`,
    allowed = [email]
  const codes: string[] = [],
    links: { kind: string; url: string }[] = []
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
  async function request(
    path: string,
    data?: unknown,
    cookie = '',
    method = 'POST'
  ) {
    return auth.handler(
      new Request(origin + '/api/auth' + path, {
        method,
        headers: { origin, 'content-type': 'application/json', cookie },
        ...(method === 'POST' ? { body: JSON.stringify(data ?? {}) } : {})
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
    const cookie = response.headers
      .getSetCookie()
      .map((v) => v.split(';')[0])
      .join('; ')
    const session = await auth.api.getSession({
      headers: new Headers({ cookie })
    })
    expect(session?.user.email).toBe(email)
    if (session) created.push(session.user.id)
    return { cookie, id: session!.user.id }
  }
  return { email, allowed, codes, links, auth, request, signIn }
}
test('email codes are generic for unlisted addresses, hashed, single-use and silently throttled', async () => {
  const f = fixture()
  const denied = await f.request('/email-otp/send-verification-otp', {
    email: 'unlisted@example.test',
    type: 'sign-in'
  })
  const allowed = await f.request('/email-otp/send-verification-otp', {
    email: f.email,
    type: 'sign-in'
  })
  expect(await allowed.json()).toEqual(await denied.json())
  expect(f.codes).toHaveLength(1)
  const throttled = await f.request('/email-otp/send-verification-otp', {
    email: f.email,
    type: 'sign-in'
  })
  expect(throttled.status).toBe(200)
  expect(f.codes).toHaveLength(1)
  const [stored] =
    await sql`SELECT value FROM auth_verification WHERE identifier=${'sign-in-otp-' + f.email}`
  expect(stored.value).not.toContain(f.codes[0])
  const signed = await f.request('/sign-in/email-otp', {
    email: f.email,
    otp: f.codes[0]
  })
  expect(signed.status).toBe(200)
  const session = await f.auth.api.getSession({
    headers: new Headers({
      cookie: signed.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ')
    })
  })
  created.push(session!.user.id)
  expect(
    (await f.request('/sign-in/email-otp', { email: f.email, otp: f.codes[0] }))
      .status
  ).not.toBe(200)
})
test('unverified and removed accounts cannot create password sessions; removal revokes existing access', async () => {
  const f = fixture(),
    { id, cookie } = await f.signIn()
  await sql`INSERT INTO auth_account (id,account_id,provider_id,user_id,password) VALUES (${randomUUID()},${id},'credential',${id},${await hashPassword(password)})`
  const handle = createProjectHandler(db, {
    origin,
    allowedEmails: f.allowed,
    getSession: (headers) => f.auth.api.getSession({ headers })
  })
  expect(
    (
      await handle(
        new Request(origin + '/api/projects', { headers: { cookie } })
      )
    ).status
  ).toBe(200)
  f.allowed.splice(0)
  expect(
    (
      await handle(
        new Request(origin + '/api/projects', { headers: { cookie } })
      )
    ).status
  ).toBe(403)
  const before = await sql`SELECT id FROM auth_session WHERE user_id=${id}`
  const blocked = await f.request('/sign-in/email', {
    email: f.email,
    password
  })
  expect(blocked.status).toBe(403)
  expect(blocked.headers.get('set-cookie')).toBeNull()
  expect(
    (await sql`SELECT id FROM auth_session WHERE user_id=${id}`).length
  ).toBe(before.length)
  expect(
    (
      await f.request('/sign-in/email', {
        email: f.email,
        password: 'Wrong password 123!'
      })
    ).status
  ).toBe(401)
  f.allowed.push(f.email)
  await sql`UPDATE auth_user SET email_verified=false WHERE id=${id}`
  expect(
    (await f.request('/sign-in/email', { email: f.email, password })).status
  ).toBe(403)
  expect(
    (
      await f.request('/sign-up/email', {
        email: f.email,
        password,
        name: 'No signup'
      })
    ).status
  ).not.toBe(200)
})
test('projects persist through CRUD, enforce ownership and versions, reject unsafe links and cross-site writes', async () => {
  const f = fixture(),
    { cookie } = await f.signIn()
  const handle = createProjectHandler(db, {
    origin,
    allowedEmails: f.allowed,
    getSession: (headers) => f.auth.api.getSession({ headers })
  })
  const req = (
    method = 'GET',
    tail = '',
    data?: unknown,
    headers: Record<string, string> = {}
  ) =>
    handle(
      new Request(origin + '/api/projects' + tail, {
        method,
        headers: {
          origin,
          cookie,
          'content-type': 'application/json',
          ...headers
        },
        ...(data ? { body: JSON.stringify(data) } : {})
      })
    )
  const input = {
    name: 'Test project',
    description: 'Editable inventory',
    category: 'app',
    hosting: 'Herman',
    repository: 'https://github.com/example/project',
    tunnelUrl: null,
    notes: 'Private note',
    resources: [{ label: 'Logs', url: 'https://logs.example.test' }],
    domains: [{ hostname: 'APP.example.test', purpose: 'Website' }]
  }
  const createdResponse = await req('POST', '', input)
  expect(createdResponse.status).toBe(201)
  const { id } = await createdResponse.json()
  const [record] = await (await req()).json()
  expect(record.domains).toEqual([
    { hostname: 'app.example.test', purpose: 'Website' }
  ])
  expect(record.resources[0].label).toBe('Logs')
  const updated = { ...input, name: 'Updated project', version: 1 }
  expect((await req('PUT', '/' + id, updated)).status).toBe(200)
  expect((await req('PUT', '/' + id, updated)).status).toBe(409)
  expect(
    (await req('POST', '', { ...input, repository: 'javascript:alert(1)' }))
      .status
  ).toBe(400)
  expect(
    (
      await req('POST', '', {
        ...input,
        domains: [
          { hostname: 'https://app.example.test/path', purpose: 'Website' }
        ]
      })
    ).status
  ).toBe(400)
  expect(
    (await req('POST', '', input, { origin: 'https://another.example' })).status
  ).toBe(403)
  const other = fixture(),
    second = await other.signIn()
  const otherHandle = createProjectHandler(db, {
    origin,
    allowedEmails: other.allowed,
    getSession: (headers) => other.auth.api.getSession({ headers })
  })
  expect(
    await (
      await otherHandle(
        new Request(origin + '/api/projects', {
          headers: { cookie: second.cookie }
        })
      )
    ).json()
  ).toEqual([])
  expect(
    (
      await otherHandle(
        new Request(origin + '/api/projects/' + id, {
          method: 'DELETE',
          headers: {
            origin,
            cookie: second.cookie,
            'content-type': 'application/json'
          },
          body: JSON.stringify({ version: 2 })
        })
      )
    ).status
  ).toBe(409)
  expect((await req('DELETE', '/' + id, { version: 2 })).status).toBe(200)
  expect(await (await req()).json()).toEqual([])
})
test('starter import is repeatable, refreshes untouched projects and keeps edits', async () => {
  const f = fixture(),
    { id: userId, cookie } = await f.signIn(),
    handle = createProjectHandler(db, {
      origin,
      allowedEmails: f.allowed,
      getSession: (headers) => f.auth.api.getSession({ headers })
    })
  const request = (method: string, tail = '', data?: unknown) =>
    handle(
      new Request(origin + '/api/projects' + tail, {
        method,
        headers: {
          origin,
          cookie,
          ...(data ? { 'content-type': 'application/json' } : {})
        },
        ...(data ? { body: JSON.stringify(data) } : {})
      })
    )
  const list = async () =>
    (await (await request('GET')).json()) as {
      id: string
      name: string
      version: number
      domains: { hostname: string; purpose: string }[]
    }[]
  const first = await request('POST', '/import')
  expect(first.status).toBe(200)
  expect(await first.json()).toEqual({
    success: true,
    added: starter.length,
    refreshed: 0
  })
  const hostnames = starter.reduce((n, p) => n + p.domains.length, 0)
  const projects = await list()
  expect(projects).toHaveLength(starter.length)
  expect(projects.reduce((n, p) => n + p.domains.length, 0)).toBe(hostnames)
  const balmId = `${userId}-starter-balm`,
    sticky = projects.find((p) => p.id === `${userId}-starter-sticky`)!
  // An edited project is never refreshed by later imports.
  const { id: _starterId, ...stickyInput } = starter.find(
    (p) => p.id === 'sticky'
  )!
  expect(
    (
      await request('PUT', '/' + sticky.id, {
        ...stickyInput,
        resources: [],
        name: 'My sticky',
        version: sticky.version
      })
    ).status
  ).toBe(200)
  // Simulate an untouched project imported from an older starter list.
  await sql`DELETE FROM domain WHERE project_id=${balmId}`
  await sql`INSERT INTO domain (id, project_id, hostname, purpose) VALUES (${randomUUID()}, ${balmId}, 'retired.example.test', 'Website')`
  await sql`DELETE FROM project WHERE id=${`${userId}-starter-moss`}`
  const second = await request('POST', '/import')
  expect(await second.json()).toEqual({
    success: true,
    added: 1,
    refreshed: starter.length - 2
  })
  const after = await list()
  expect(after).toHaveLength(starter.length)
  const balm = after.find((p) => p.id === balmId)!
  expect(balm.version).toBe(1)
  expect(balm.domains.map((d) => d.hostname).sort()).toEqual(
    starter
      .find((p) => p.id === 'balm')!
      .domains.map((d) => d.hostname)
      .sort()
  )
  const kept = after.find((p) => p.id === sticky.id)!
  expect(kept.name).toBe('My sticky')
  expect(kept.version).toBe(2)
})
test('starter inventory is valid and has unique ids and hostnames', () => {
  for (const { id: _id, ...item } of starter)
    expect(
      projectInput.safeParse({ ...item, resources: [] }).success
    ).toBeTrue()
  expect(new Set(starter.map((p) => p.id)).size).toBe(starter.length)
  const hosts = starter.flatMap((p) => p.domains.map((d) => d.hostname))
  expect(new Set(hosts).size).toBe(hosts.length)
})
test('reset and magic links are single-use and refuse off-site callbacks', async () => {
  const f = fixture(),
    { id } = await f.signIn()
  for (const redirectTo of [
    'https://evil.example',
    '//evil.example',
    '/.//evil.example',
    '/\t/evil.example',
    '/\\evil.example'
  ]) {
    await sql`TRUNCATE auth_rate_limit`
    expect(
      (
        await f.request('/sign-in/magic-link', {
          email: f.email,
          callbackURL: redirectTo
        })
      ).status
    ).toBe(403)
  }
  await sql`TRUNCATE auth_rate_limit, auth_email_limit`
  expect(
    (
      await f.request('/request-password-reset', {
        email: f.email,
        redirectTo: '/auth/reset-password'
      })
    ).status
  ).toBe(200)
  const reset = f.links.find((l) => l.kind === 'reset-password')!.url
  const token = new URL(reset).pathname.split('/').at(-1)!
  expect(
    (await f.request('/reset-password', { token, newPassword: password }))
      .status
  ).toBe(200)
  expect(
    (await f.request('/reset-password', { token, newPassword: password }))
      .status
  ).not.toBe(200)
  expect(
    (await f.request('/sign-in/email', { email: f.email, password })).status
  ).toBe(200)
  await sql`TRUNCATE auth_rate_limit, auth_email_limit`
  expect(
    (
      await f.request('/sign-in/magic-link', {
        email: f.email,
        callbackURL: '/'
      })
    ).status
  ).toBe(200)
  const link = f.links.find((l) => l.kind === 'magic-link')!.url
  const verify = () =>
    f.auth.handler(new Request(link, { headers: { origin } }))
  const first = await verify()
  expect(first.headers.get('set-cookie')).not.toBeNull()
  const replay = await verify()
  expect(replay.headers.get('set-cookie')).toBeNull()
  expect(id).toBeTruthy()
})
test('profile photos are processed, bounded, private and removable', async () => {
  const f = fixture(),
    { cookie } = await f.signIn()
  const handle = createProfileHandler(db, {
    origin,
    adminEmails: f.allowed,
    getSession: (headers) => f.auth.api.getSession({ headers })
  })
  const photo = await sharp({
    create: { width: 500, height: 350, channels: 3, background: '#284ca8' }
  })
    .jpeg()
    .withMetadata()
    .toBuffer()
  const request = (
    method: string,
    data?: Uint8Array,
    headers: Record<string, string> = {}
  ) =>
    handle(
      new Request(origin + '/api/profile/avatar', {
        method,
        headers: { origin, cookie, 'content-type': 'image/jpeg', ...headers },
        ...(data ? { body: new Uint8Array(data).buffer } : {})
      })
    )
  expect(
    (await handle(new Request(origin + '/api/profile/avatar'))).status
  ).toBe(401)
  expect((await request('PUT', photo)).status).toBe(200)
  const image = await request('GET')
  expect(image.headers.get('cache-control')).toBe('no-store')
  const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata()
  expect(meta.width).toBe(256)
  expect(meta.height).toBe(256)
  expect(meta.exif).toBeUndefined()
  expect((await request('PUT', Buffer.from('not an image'))).status).toBe(400)
  expect((await request('PUT', Buffer.alloc(2 * 1024 * 1024 + 1))).status).toBe(
    413
  )
  expect(
    (await request('PUT', photo, { 'content-type': 'text/html' })).status
  ).toBe(415)
  expect(
    (await request('PUT', photo, { origin: 'https://evil.example' })).status
  ).toBe(403)
  const other = fixture(),
    session = await other.signIn()
  const otherHandle = createProfileHandler(db, {
    origin,
    adminEmails: other.allowed,
    getSession: (headers) => other.auth.api.getSession({ headers })
  })
  expect(
    (
      await otherHandle(
        new Request(origin + '/api/profile/avatar', {
          headers: { cookie: session.cookie }
        })
      )
    ).status
  ).toBe(404)
  expect((await request('DELETE')).status).toBe(200)
  expect((await request('GET')).status).toBe(404)
})
