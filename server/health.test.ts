import { expect, test } from 'bun:test'
import { createHealthCheck, healthResponse } from '../src/server/health'

const revision = 'a'.repeat(40)

test('ready database reports ok and the baked revision', async () => {
  const url = process.env.TEST_DATABASE_URL
  if (!url) throw new Error('TEST_DATABASE_URL is required')
  const response = await healthResponse(createHealthCheck(url), revision)
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toEqual({ ok: true, revision })
})

test('unreachable database reports 503 without connection details', async () => {
  const started = Date.now()
  const response = await healthResponse(
    createHealthCheck('postgres://user:secret-value@127.0.0.1:1/shinning'),
    revision
  )
  expect(response.status).toBe(503)
  const body = await response.text()
  expect(JSON.parse(body)).toEqual({ ok: false })
  expect(body).not.toContain('secret-value')
  expect(Date.now() - started).toBeLessThan(5000)
})

test('missing schema reports 503', async () => {
  const url = new URL(process.env.TEST_DATABASE_URL!)
  url.pathname = '/postgres'
  const response = await healthResponse(
    createHealthCheck(url.toString()),
    revision
  )
  expect(response.status).toBe(503)
})
