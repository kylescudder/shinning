// A stand-in for Brevo's transactional email API, the only way Shinning sends
// sign-in emails. e2e/run.ts starts it and points BREVO_API_URL at it, so the
// browser tests can read the code or link a person would get, and nothing is
// ever mailed. It accepts only the request Shinning makes; anything else is
// refused and recorded, and e2e/run.ts fails the run if that list isn't empty.
// server/auth-email.test.ts uses it too.
//
// Test-only control endpoint (not part of Shinning):
//   GET  /control?to=<address>  the messages sent to that address
//   POST /control {fail: true}  refuse every email until {fail: false}
export interface SentEmail {
  to: string
  subject: string
  text: string
  html: string
}

export function startFakeBrevo({
  apiKey,
  from,
  port = 0
}: {
  apiKey: string
  from: string
  port?: number
}) {
  const sent: SentEmail[] = []
  const unexpected: string[] = []
  let failing = false
  const refuse = (request: Request, why: string, status: number) => {
    unexpected.push(
      `${request.method} ${new URL(request.url).pathname}: ${why}`
    )
    return new Response(null, { status })
  }
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port,
    async fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === '/control') {
        if (request.method === 'POST') {
          failing = !!(await request.json()).fail
          return Response.json({ ok: true })
        }
        const to = url.searchParams.get('to')?.toLowerCase()
        return Response.json({
          messages: sent.filter((message) => message.to === to)
        })
      }
      if (url.pathname !== '/v3/smtp/email')
        return refuse(request, 'not an endpoint Shinning uses', 404)
      if (request.method !== 'POST')
        return refuse(request, 'expected POST', 405)
      if (request.headers.get('api-key') !== apiKey)
        return refuse(request, 'missing or wrong api-key', 401)
      const body = await request.json().catch(() => null)
      const to: unknown = body?.to
      if (
        body?.sender?.email !== from ||
        !Array.isArray(to) ||
        to.length !== 1 ||
        typeof to[0]?.email !== 'string' ||
        typeof body.subject !== 'string' ||
        typeof body.textContent !== 'string' ||
        typeof body.htmlContent !== 'string'
      )
        return refuse(request, 'not a single transactional email', 400)
      if (failing) return new Response(null, { status: 500 })
      sent.push({
        to: to[0].email.toLowerCase(),
        subject: body.subject,
        text: body.textContent,
        html: body.htmlContent
      })
      return Response.json(
        { messageId: `<e2e-${sent.length}@brevo.test>` },
        { status: 201 }
      )
    }
  })
  return {
    url: `http://127.0.0.1:${server.port}/v3`,
    port: server.port,
    apiKey,
    sent,
    unexpected,
    stop: () => server.stop(true)
  }
}
