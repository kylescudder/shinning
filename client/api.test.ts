import { afterEach, expect, test } from 'bun:test'
import { api, ApiError } from '../src/lib/api'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})
// Stands in for the network: the response a proxy or the API would give.
function respond(response: Response | Error) {
  const calls: Request[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(new Request(new URL(String(input), 'http://localhost'), init))
    if (response instanceof Error) throw response
    return response
  }) as unknown as typeof fetch
  return calls
}
async function rejection(run: () => Promise<unknown>) {
  try {
    await run()
  } catch (error) {
    return error as ApiError
  }
  throw new Error('Expected the call to fail.')
}

test('a successful response is returned, and writes send JSON', async () => {
  const calls = respond(Response.json({ id: 'new' }, { status: 201 }))
  expect(await api('/api/projects', 'POST', { name: 'x' })).toEqual({
    id: 'new'
  })
  expect(calls[0].method).toBe('POST')
  expect(calls[0].headers.get('content-type')).toBe('application/json')
  expect(await calls[0].json()).toEqual({ name: 'x' })
})

test("the API's own error message and status are kept", async () => {
  respond(
    Response.json(
      {
        error:
          'This project changed or was removed. Reload before saving again.'
      },
      { status: 409 }
    )
  )
  const error = await rejection(() => api('/api/projects/id', 'PUT', {}))
  expect(error).toBeInstanceOf(ApiError)
  expect(error.status).toBe(409)
  expect(error.message).toBe(
    'This project changed or was removed. Reload before saving again.'
  )
})

test('a gateway error page gives a plain message, not a JSON parse error', async () => {
  const page = () =>
    new Response('<html><body>502 Bad Gateway</body></html>', {
      status: 502,
      headers: { 'content-type': 'text/html' }
    })
  respond(page())
  const load = await rejection(() => api())
  expect(load.status).toBe(502)
  expect(load.message).toBe('Unable to load your projects. Please try again.')
  respond(page())
  const save = await rejection(() => api('/api/projects', 'POST', {}))
  expect(save.message).toBe('Unable to save your changes. Please try again.')
})

test('a network failure or an unexpected success body is reported plainly', async () => {
  respond(new TypeError('Failed to fetch'))
  const offline = await rejection(() => api())
  expect(offline.status).toBe(0)
  expect(offline.message).toBe(
    'Shinning could not be reached. Check your connection and try again.'
  )
  respond(new Response('<html>Sign in</html>', { status: 200 }))
  const odd = await rejection(() => api())
  expect(odd.message).toBe(
    'Shinning sent an unexpected response. Please try again.'
  )
})
