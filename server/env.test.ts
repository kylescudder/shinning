import { expect, test } from 'bun:test'
import { readEnv } from '../src/server/env'

const base = {
  DATABASE_URL: 'postgres://user:db-secret@localhost:5432/shinning',
  APP_ORIGIN: 'http://localhost:4321',
  BETTER_AUTH_URL: 'http://localhost:4321',
  BETTER_AUTH_SECRET: 'auth-secret-value-with-32-characters!!',
  BREVO_API_KEY: 'brevo-key-value',
  AUTH_EMAIL_FROM: 'shinning@example.test',
  AUTH_EMAIL_DAILY_LIMIT: '40',
  AUTH_ALLOWED_EMAILS: ' Owner@Example.test , second@example.test,'
}
const error = (env: Record<string, string | undefined>) => {
  try {
    readEnv(env)
  } catch (thrown) {
    return (thrown as Error).message
  }
  return undefined
}

test('a complete environment is read, with the allowlist normalised', () => {
  const env = readEnv(base)
  expect(env.AUTH_ALLOWED_EMAILS).toEqual([
    'owner@example.test',
    'second@example.test'
  ])
  expect(env.BREVO_API_URL).toBe('https://api.brevo.com/v3')
  expect(env.PORT).toBe(4321)
  expect(env.NODE_ENV).toBe('development')
})

test('errors name the missing or invalid setting, never a value', () => {
  for (const name of Object.keys(base)) {
    const message = error({ ...base, [name]: undefined })
    expect(message, name).toContain(name)
    for (const value of ['db-secret', 'auth-secret-value', 'brevo-key-value'])
      expect(message, name).not.toContain(value)
  }
  expect(error({ ...base, BETTER_AUTH_SECRET: 'too short' })).toContain(
    'BETTER_AUTH_SECRET'
  )
  expect(error({ ...base, AUTH_ALLOWED_EMAILS: ' , ' })).toContain(
    'AUTH_ALLOWED_EMAILS'
  )
  expect(error({ ...base, AUTH_ALLOWED_EMAILS: 'not-an-email' })).toContain(
    'AUTH_ALLOWED_EMAILS'
  )
  expect(
    error({ ...base, DATABASE_URL: 'mysql://localhost/shinning' })
  ).toContain('DATABASE_URL')
})

test('the auth URL must match the app origin, and use https in production', () => {
  expect(error({ ...base, BETTER_AUTH_URL: 'http://127.0.0.1:4321' })).toBe(
    'APP_ORIGIN must equal BETTER_AUTH_URL'
  )
  expect(error({ ...base, NODE_ENV: 'production' })).toBe(
    'APP_ORIGIN must use https in production'
  )
  expect(
    error({
      ...base,
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://shinning.example.test',
      BETTER_AUTH_URL: 'https://shinning.example.test/'
    })
  ).toBeUndefined()
  expect(error({ ...base, APP_ORIGIN: 'http://localhost:4321/app' })).toContain(
    'APP_ORIGIN'
  )
})

test('BREVO_API_URL accepts https anywhere, and plain http only on this machine', () => {
  for (const url of [
    'https://api.brevo.com/v3',
    'https://brevo.example.test/v3/',
    'http://127.0.0.1:9999/v3',
    'http://localhost:9999/v3'
  ])
    expect(error({ ...base, BREVO_API_URL: url }), url).toBeUndefined()
  expect(
    readEnv({ ...base, BREVO_API_URL: 'https://brevo.example.test/v3/' })
      .BREVO_API_URL
  ).toBe('https://brevo.example.test/v3')
  for (const url of [
    'http://brevo.example.test/v3',
    'http://10.0.0.5/v3',
    'https://user:pass@brevo.example.test/v3',
    'https://brevo.example.test/v3?key=1',
    'ftp://brevo.example.test/v3',
    'not a url'
  ])
    expect(error({ ...base, BREVO_API_URL: url }), url).toContain(
      'BREVO_API_URL'
    )
})

test('a value that is not a URL at all is reported by its setting name', () => {
  for (const name of [
    'DATABASE_URL',
    'APP_ORIGIN',
    'BETTER_AUTH_URL',
    'BREVO_API_URL'
  ])
    expect(error({ ...base, [name]: 'not a url' }), name).toBe(
      `Invalid environment variables: ${name}`
    )
})
