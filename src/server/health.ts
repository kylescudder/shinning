import postgres from 'postgres'

// Readiness for Herman's deploy acceptance and the image HEALTHCHECK: the
// database must be reachable and the inventory table readable.
export function createHealthCheck(databaseUrl: string) {
  let probe: Promise<void> | undefined
  return () => {
    // Concurrent probes share one connection attempt.
    probe ??= check().finally(() => {
      probe = undefined
    })
    return probe
  }

  async function check() {
    // Own this connection so a deadline can retire it without touching app SQL.
    const sql = postgres(databaseUrl, {
      max: 1,
      connect_timeout: 2,
      connection: { statement_timeout: 3000 },
      onnotice: () => {}
    })
    const query = sql`SELECT id FROM project LIMIT 0`
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        query,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), 3000)
        })
      ])
    } catch (error) {
      // Closing the socket doesn't stop a backend waiting on a lock, so cancel
      // it. The cancel request uses its own connection, so bound it too.
      await Promise.race([query.cancel(), Bun.sleep(500)]).catch(() => {})
      throw error
    } finally {
      clearTimeout(timer)
      // A statement timeout cannot stop a socket that never reaches Postgres.
      await sql.end({ timeout: 0 })
    }
  }
}

export async function healthResponse(
  check: () => Promise<void>,
  revision: string
) {
  const headers = { 'Cache-Control': 'no-store' }
  try {
    await check()
  } catch {
    // Never echo dependency errors: they can contain connection details.
    return Response.json({ ok: false }, { status: 503, headers })
  }
  return Response.json({ ok: true, revision }, { headers })
}
