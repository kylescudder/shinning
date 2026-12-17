import { expect, test } from 'bun:test'
import { createProjectHandler } from '../src/server/project-handler'

// These requests are all answered before the handler touches the database,
// so a database stand-in that throws proves none of them reach it.
const unreachable = new Proxy(
  {},
  {
    get() {
      throw new Error('The database must not be reached.')
    }
  }
) as never
const origin = 'http://localhost:4321'
const owner = { id: 'owner', email: 'owner@example.test', emailVerified: true }
const handler = (user: typeof owner | null, allowed = [owner.email]) =>
  createProjectHandler(unreachable, {
    origin,
    allowedEmails: allowed,
    getSession: async () => (user ? { user } : null)
  })
const request = (
  method = 'GET',
  tail = '',
  body?: BodyInit,
  headers: Record<string, string> = { origin }
) =>
  new Request(origin + '/api/projects' + tail, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body
  })

test('signed-out requests cannot read the inventory', async () => {
  const response = await handler(null)(request())
  expect(response.status).toBe(401)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await response.json()).toEqual({
    error: 'Sign in to view your projects.'
  })
})

test('a session is not enough: the email must be verified and allowlisted', async () => {
  const unverified = await handler({ ...owner, emailVerified: false })(
    request()
  )
  expect(unverified.status).toBe(403)
  const unlisted = await handler(owner, ['someone@example.test'])(request())
  expect(unlisted.status).toBe(403)
  expect(await unlisted.json()).toEqual({
    error: 'This account does not have access.'
  })
  // The allowlist comparison ignores case and spacing in the session email:
  // this request gets past access checks to validation.
  const listed = handler({ ...owner, email: ' Owner@Example.test ' })
  expect((await listed(request('POST', '', '{"name":""}'))).status).toBe(400)
})

test('writes from another site, or with no origin, are refused', async () => {
  const handle = handler(owner)
  const refused: Record<string, string>[] = [
    {},
    { origin: 'https://evil.example' },
    { origin, 'sec-fetch-site': 'cross-site' }
  ]
  for (const headers of refused)
    for (const [method, tail] of [
      ['POST', ''],
      ['POST', '/import'],
      ['PUT', '/id'],
      ['DELETE', '/id']
    ])
      expect(
        (await handle(request(method, tail, '{}', headers))).status,
        `${method} ${tail} ${JSON.stringify(headers)}`
      ).toBe(403)
})

test('malformed, oversized or unversioned bodies are refused before saving', async () => {
  const handle = handler(owner)
  expect((await handle(request('POST', '', 'not json'))).status).toBe(400)
  expect((await handle(request('POST', ''))).status).toBe(400)
  const huge = await handle(request('POST', '', 'x'.repeat(100_001)))
  expect(huge.status).toBe(413)
  expect(await huge.json()).toEqual({ error: 'This project is too large.' })
  const unversioned = await handle(request('PUT', '/id', '{"name":"x"}'))
  expect(unversioned.status).toBe(400)
  expect(await unversioned.json()).toEqual({
    error: 'A project version is required. Reload and try again.'
  })
  expect((await handle(request('DELETE', '/id', '{"version":0}'))).status).toBe(
    400
  )
  const invalid = await handle(request('POST', '', '{"name":""}'))
  expect(invalid.status).toBe(400)
})

test('unknown routes are not found', async () => {
  const handle = handler(owner)
  expect((await handle(request('GET', '/some-id'))).status).toBe(404)
  expect((await handle(request('POST', '/some-id', '{}'))).status).toBe(404)
})

test('a database failure is reported without detail, as a load or a save', async () => {
  const broken = createProjectHandler(
    new Proxy(
      {},
      {
        get() {
          throw new Error('relation "project" does not exist')
        }
      }
    ) as never,
    {
      origin,
      allowedEmails: [owner.email],
      getSession: async () => ({ user: owner })
    }
  )
  const load = await broken(request())
  expect(load.status).toBe(500)
  expect(await load.json()).toEqual({
    error: 'Unable to load your projects. Please try again.'
  })
  const save = await broken(
    request(
      'POST',
      '',
      JSON.stringify({
        name: 'x',
        description: '',
        category: 'app',
        repository: null,
        tunnelUrl: null,
        hosting: '',
        notes: '',
        resources: [],
        domains: []
      })
    )
  )
  expect(save.status).toBe(500)
  expect(await save.json()).toEqual({
    error: 'Unable to save the inventory. Please try again.'
  })
})
