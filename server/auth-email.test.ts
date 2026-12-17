import { expect, test } from 'bun:test'
import {
  renderCodeEmail,
  renderLinkEmail,
  sendLinkEmail,
  sendLoginEmail
} from '../src/server/auth-email'
import { startFakeBrevo } from '../e2e/brevo'

const origin = 'https://shinning.auth.test'

test('auth emails are branded, escape links and only link to this site', () => {
  const code = renderCodeEmail(origin, '123456')
  expect(code.subject).toBe('123456 is your Shinning sign-in code')
  expect(code.html).toContain(`src="${origin}/email-logo.png"`)
  expect(code.html).toContain('Shinning')
  expect(code.html).toContain('>123456<')
  expect(code.text).toContain('123456')
  expect(() => renderCodeEmail(origin, '12345<')).toThrow()

  const url = `${origin}/api/auth/magic-link/verify?token=abc&callbackURL=%2F"x`
  const link = renderLinkEmail(origin, 'magic-link', url)
  // URL parsing percent-encodes the quote; & is HTML-escaped in attributes.
  expect(link.html).toContain('token=abc&amp;callbackURL=%2F%22x')
  expect(link.html).not.toContain('callbackURL=%2F"x')
  expect(link.text).toContain(new URL(url).href)

  const reset = renderLinkEmail(
    origin,
    'reset-password',
    `${origin}/api/auth/reset-password/t`
  )
  expect(reset.subject).toBe('Set your Shinning password')
  expect(reset.html).toContain('30 minutes')

  expect(() =>
    renderLinkEmail(origin, 'magic-link', 'https://attacker.example/verify')
  ).toThrow('Unexpected sign-in link origin')
})

test('emails go to the configured Brevo API, and a failure reveals nothing', async () => {
  const brevo = startFakeBrevo({
    apiKey: 'brevo-test-key',
    from: 'shinning@example.test'
  })
  const config = {
    apiKey: 'brevo-test-key',
    from: 'shinning@example.test',
    apiUrl: brevo.url
  }
  try {
    await sendLoginEmail(config, origin, 'Person@Example.test', '654321')
    await sendLinkEmail(
      config,
      origin,
      'person@example.test',
      'magic-link',
      `${origin}/api/auth/magic-link/verify?token=t`
    )
    expect(brevo.unexpected).toEqual([])
    expect(brevo.sent.map((m) => [m.to, m.subject])).toEqual([
      ['person@example.test', '654321 is your Shinning sign-in code'],
      ['person@example.test', 'Your Shinning sign-in link']
    ])

    const failed = async (run: () => Promise<void>) => {
      try {
        await run()
      } catch (error) {
        return error as { status?: string; message: string }
      }
    }
    for (const broken of [
      { ...config, apiKey: 'wrong-key' },
      { ...config, apiUrl: 'http://127.0.0.1:1/v3' }
    ]) {
      const error = await failed(() =>
        sendLoginEmail(broken, origin, 'person@example.test', '111222')
      )
      expect(error?.status).toBe('SERVICE_UNAVAILABLE')
      expect(error?.message).toBe(
        'The sign-in email could not be sent. Please try again later.'
      )
      expect(JSON.stringify(error)).not.toContain('111222')
      expect(JSON.stringify(error)).not.toContain('wrong-key')
    }
    expect(brevo.sent).toHaveLength(2)
  } finally {
    brevo.stop()
  }
})
