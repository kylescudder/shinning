import { afterAll, beforeEach, expect, test } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { account, origin, removeAccounts, sql } from './support'
import starter from '../src/data/projects.json'

const created: string[] = []
beforeEach(async () => {
  await sql`TRUNCATE auth_rate_limit, auth_email_limit`
})
afterAll(() => removeAccounts(created))

const project = {
  name: 'Session test project',
  description: '',
  category: 'app',
  repository: null,
  tunnelUrl: null,
  hosting: 'Herman',
  notes: '',
  resources: [],
  domains: [{ hostname: 'session.example.test', purpose: 'Website' }]
}

test('an expired session, a forged cookie and a signed-out session are all refused', async () => {
  const a = account(created)
  const { cookie, id } = await a.signIn()
  expect((await a.inventory(cookie)).status).toBe(200)
  expect(
    (
      await a.profile(
        new Request(origin + '/api/profile', { headers: { cookie } })
      )
    ).status
  ).toBe(200)

  // Same token, forged signature.
  const [name, value] = cookie.split('; ')[0].split('=')
  const token = decodeURIComponent(value).split('.')[0]
  const forged = `${name}=${encodeURIComponent(token + '.' + 'A'.repeat(43) + '=')}`
  expect((await a.inventory(forged)).status).toBe(401)
  expect((await a.inventory('')).status).toBe(401)

  // Expired in the database: refused on the next request.
  await sql`UPDATE auth_session SET expires_at = now() - interval '1 second' WHERE token = ${token}`
  expect((await a.inventory(cookie)).status).toBe(401)
  expect(
    (
      await a.profile(
        new Request(origin + '/api/profile', { headers: { cookie } })
      )
    ).status
  ).toBe(401)

  // Signing out deletes the session; its cookie stops working. (A new code
  // for the same address within a minute would be silently held back.)
  await sql`TRUNCATE auth_email_limit`
  const second = await a.signIn()
  expect((await a.inventory(second.cookie)).status).toBe(200)
  expect((await a.request('/sign-out', {}, second.cookie)).status).toBe(200)
  expect((await a.inventory(second.cookie)).status).toBe(401)
  const left =
    await sql`SELECT id FROM auth_session WHERE user_id = ${id} AND expires_at > now()`
  expect(left).toHaveLength(0)
})

test('password sign-in is rate limited per client address', async () => {
  const a = account(created)
  const { id } = await a.signIn()
  const password = randomBytes(18).toString('base64url')
  await sql`INSERT INTO auth_account (id, account_id, provider_id, user_id, password)
    VALUES (${randomUUID()}, ${id}, 'credential', ${id}, ${await hashPassword(password)})`
  const wrong = randomBytes(18).toString('base64url')
  const attempt = (ip: string, pass = wrong) =>
    a.request('/sign-in/email', { email: a.email, password: pass }, '', {
      'cf-connecting-ip': ip
    })
  for (let i = 0; i < 5; i++)
    expect((await attempt('203.0.113.7')).status).toBe(401)
  // The sixth try in a minute is refused, even with the right password.
  expect((await attempt('203.0.113.7', password)).status).toBe(429)
  // Another address has its own budget.
  expect((await attempt('203.0.113.8', password)).status).toBe(200)
})

test('another account cannot change, delete or import over your projects, even with the right version', async () => {
  const owner = account(created)
  const intruder = account(created)
  const mine = await owner.signIn()
  const theirs = await intruder.signIn()
  const response = await owner.inventory(mine.cookie, 'POST', '', project)
  expect(response.status).toBe(201)
  const { id } = await response.json()
  const history = '/' + id + '/cd-runs'
  expect((await intruder.inventory(theirs.cookie, 'GET', history)).status).toBe(
    404
  )
  expect((await owner.inventory(mine.cookie, 'GET', history)).status).toBe(400)

  expect(
    (
      await intruder.inventory(theirs.cookie, 'PUT', '/' + id, {
        ...project,
        name: 'Taken over',
        domains: [],
        version: 1
      })
    ).status
  ).toBe(409)
  expect(
    (
      await intruder.inventory(theirs.cookie, 'DELETE', '/' + id, {
        version: 1
      })
    ).status
  ).toBe(409)
  expect(
    (await intruder.inventory(theirs.cookie, 'POST', '/import', {})).status
  ).toBe(200)
  expect(await (await intruder.inventory(theirs.cookie)).json()).toHaveLength(
    starter.length
  )

  const [record] = await (await owner.inventory(mine.cookie)).json()
  expect(record).toMatchObject({
    id,
    name: 'Session test project',
    version: 1,
    domains: [{ hostname: 'session.example.test', purpose: 'Website' }]
  })
  expect(await (await owner.inventory(mine.cookie)).json()).toHaveLength(1)
})

test('projects cannot be assigned to another owner or given a chosen id', async () => {
  const a = account(created)
  const { cookie, id: userId } = await a.signIn()
  for (const extra of [
    { ownerId: 'someone-else' },
    { id: 'chosen-id' },
    { version: 7 }
  ]) {
    const response = await a.inventory(cookie, 'POST', '', {
      ...project,
      ...extra
    })
    expect(response.status, JSON.stringify(extra)).toBe(400)
  }
  expect(
    await sql`SELECT id FROM project WHERE owner_id = ${userId}`
  ).toHaveLength(0)
  expect(await sql`SELECT id FROM project WHERE id = 'chosen-id'`).toHaveLength(
    0
  )
})

test('the profile API and photo are refused once the address leaves the allowlist', async () => {
  const a = account(created)
  const { cookie } = await a.signIn()
  const get = (path: string) =>
    a.profile(new Request(origin + path, { headers: { cookie } }))
  expect((await get('/api/profile')).status).toBe(200)
  a.allowed.splice(0)
  expect((await get('/api/profile')).status).toBe(403)
  expect((await get('/api/profile/avatar')).status).toBe(403)
  a.allowed.push(a.email)
  expect((await get('/api/profile')).status).toBe(200)
})
