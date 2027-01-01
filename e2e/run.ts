// Self-contained test run: `bun run test` (Bun suites) or
// `bun run test:e2e [playwright args]` (Bun suites, then the browser suite).
//
// 1. Starts a throwaway Postgres cluster (initdb in a temp dir, free port),
//    unless E2E_DATABASE_URL already names a disposable local database.
// 2. Migrates it and seeds throwaway, verified password accounts. The random
//    credentials exist only in this process and the Playwright child.
// 3. Runs the Bun suites through scripts/bun-suite.ts (skipped with
//    --browser-only; --integration-only stops after them).
// 4. Starts a stand-in for Brevo (e2e/brevo.ts) so email-code, magic-link and
//    password-reset journeys can read their messages; nothing is mailed.
// 5. Builds the app, then runs Playwright. playwright.config.ts starts the
//    production server against the throwaway database on a free port. An
//    unfiltered run must then pass e2e/check-results.ts.
// 6. Stops the cluster and the stand-in and deletes the cluster's directory,
//    even on failure.
//
// No production data, accounts or secrets are used.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hashPassword } from 'better-auth/crypto'
import postgres from 'postgres'
import { startFakeGitHub } from './github'
import { startFakeBrevo } from './brevo'

// Per-repository settings.
const DATABASE_NAME = 'shinning_e2e'
const MIGRATE = ['bun', 'server/migrate.ts']
const BUILD = ['bun', 'run', 'build']
// Must match the project names in playwright.config.ts: each gets its own
// never-signed-in addresses, so first sign-ins really are first.
const PROJECTS = ['desktop', 'mobile', 'iphone']
const FLAGS = ['--integration-only', '--browser-only']

const run = (command: string[], env: NodeJS.ProcessEnv = process.env) => {
  const result = spawnSync(command[0], command.slice(1), {
    stdio: 'inherit',
    env
  })
  if (result.status !== 0)
    throw new Error(`${command.join(' ')} exited with ${result.status}`)
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

const cleanup: (() => Promise<void> | void)[] = []
async function teardown() {
  for (const step of cleanup.reverse()) {
    try {
      await step()
    } catch (error) {
      console.error('e2e cleanup:', error)
    }
  }
  cleanup.length = 0
}
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => void teardown().then(() => process.exit(130)))

async function throwawayDatabase() {
  const external = process.env.E2E_DATABASE_URL
  if (external) {
    const url = new URL(external)
    if (!['localhost', '127.0.0.1'].includes(url.hostname))
      throw new Error('E2E_DATABASE_URL must be a local disposable database.')
    if (!url.pathname.slice(1).startsWith(DATABASE_NAME))
      throw new Error('Use a disposable e2e database for this app.')
    return external
  }
  if (spawnSync('initdb', ['--version']).status !== 0)
    throw new Error(
      'initdb not found. Install Postgres (brew install postgresql@18) or set E2E_DATABASE_URL to a disposable local database.'
    )
  const dir = await mkdtemp(join(tmpdir(), `${DATABASE_NAME}-`))
  cleanup.push(() => rm(dir, { recursive: true, force: true }))
  const data = join(dir, 'data')
  const port = await freePort()
  // macOS Postgres refuses to start without a valid locale in the
  // environment; TCP only, because temp-dir socket paths can exceed the limit.
  const pgEnv = { ...process.env, LC_ALL: 'C', LANG: 'C' }
  run(
    [
      'initdb',
      '-D',
      data,
      '-U',
      'postgres',
      '--auth=trust',
      '-E',
      'UTF8',
      '--locale=C',
      '--no-instructions'
    ],
    pgEnv
  )
  run(
    [
      'pg_ctl',
      '-D',
      data,
      '-l',
      join(dir, 'postgres.log'),
      '-o',
      `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`,
      '-w',
      'start'
    ],
    pgEnv
  )
  cleanup.push(() =>
    run(['pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop'], pgEnv)
  )
  const admin = postgres(`postgres://postgres@127.0.0.1:${port}/postgres`, {
    max: 1,
    connect_timeout: 2,
    onnotice: () => {}
  })
  await admin.unsafe(`CREATE DATABASE ${DATABASE_NAME}`)
  await admin.end()
  return `postgres://postgres@127.0.0.1:${port}/${DATABASE_NAME}`
}

const address = (role: string) => `e2e-${role}-${randomUUID()}@example.test`

// Password accounts, created directly in the auth tables. Only `outsider` is
// left off AUTH_ALLOWED_EMAILS: it is verified and has a password, but must
// never get a session.
async function seedAccounts(databaseUrl: string) {
  const sql = postgres(databaseUrl, {
    max: 1,
    connect_timeout: 2,
    onnotice: () => {}
  })
  const accounts: Record<string, { email: string; password: string }> = {}
  try {
    // Reused disposable databases must start a new run's auth budget.
    // Rate limits remain enabled and accumulate normally within the run.
    await sql`TRUNCATE auth_rate_limit, auth_email_limit`
    for (const role of ['owner', 'other', 'outsider']) {
      const email = address(role)
      const password = randomBytes(24).toString('base64url')
      const userId = randomUUID()
      await sql`INSERT INTO auth_user (id, name, email, email_verified)
        VALUES (${userId}, 'E2E Tester', ${email}, true)`
      await sql`INSERT INTO auth_account (id, account_id, provider_id, user_id, password)
        VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${await hashPassword(password)})`
      accounts[role] = { email, password }
    }
  } finally {
    await sql.end()
  }
  // Allowlisted addresses with no account yet, per Playwright project.
  const newcomers = Object.fromEntries(
    PROJECTS.map((project) => [
      project,
      { code: address('code'), link: address('link') }
    ])
  )
  return { ...accounts, newcomers, unlisted: address('unlisted') } as {
    owner: { email: string; password: string }
    other: { email: string; password: string }
    outsider: { email: string; password: string }
    newcomers: Record<string, { code: string; link: string }>
    unlisted: string
  }
}

let exitCode = 1
try {
  const databaseUrl = await throwawayDatabase()
  run(MIGRATE, { ...process.env, DATABASE_URL: databaseUrl })
  if (!process.argv.includes('--browser-only'))
    run(['bun', 'scripts/bun-suite.ts'], {
      ...process.env,
      TEST_DATABASE_URL: databaseUrl
    })
  if (process.argv.includes('--integration-only')) {
    exitCode = 0
  } else {
    const accounts = await seedAccounts(databaseUrl)
    if (process.env.E2E_SKIP_BUILD !== '1') run(BUILD)

    const from = 'shinning@example.test'
    const github = startFakeGitHub()
    cleanup.push(() => github.stop(true))
    const brevo = startFakeBrevo({
      apiKey: randomBytes(16).toString('hex'),
      from
    })
    cleanup.push(() => brevo.stop())
    const port = await freePort()
    const origin = `http://localhost:${port}`
    const playwrightArgs = process.argv
      .slice(2)
      .filter((arg) => !FLAGS.includes(arg))
    const child = spawn(
      'bunx',
      ['--no-install', 'playwright', 'test', ...playwrightArgs],
      {
        stdio: 'inherit',
        env: {
          ...process.env,
          E2E_PORT: String(port),
          E2E_BASE_URL: origin,
          E2E_DATABASE_URL: databaseUrl,
          E2E_USERNAME: accounts.owner.email,
          E2E_PASSWORD: accounts.owner.password,
          E2E_ACCOUNTS: JSON.stringify(accounts),
          E2E_GITHUB_PORT: String(github.port),
          SHINNING_GITHUB_TOKEN: '',
          // Forge only, so Herman projects still cover the missing link.
          CLOUDFLARE_TUNNEL_URLS:
            'Forge=https://dash.cloudflare.com/example/tunnels/forge',
          E2E_BREVO_PORT: String(brevo.port),
          // Production server settings for the throwaway environment. Email
          // goes only to the local stand-in for Brevo.
          NODE_ENV: 'test',
          PORT: String(port),
          DATABASE_URL: databaseUrl,
          APP_ORIGIN: origin,
          BETTER_AUTH_URL: origin,
          BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
          BREVO_API_KEY: brevo.apiKey,
          BREVO_API_URL: brevo.url,
          AUTH_EMAIL_FROM: from,
          AUTH_ALLOWED_EMAILS: [
            accounts.owner.email,
            accounts.other.email,
            ...Object.values(accounts.newcomers).flatMap((n) => [
              n.code,
              n.link
            ])
          ].join(','),
          AUTH_EMAIL_DAILY_LIMIT: '40'
        }
      }
    )
    exitCode = await new Promise<number>((resolve) =>
      child.on('exit', (code) => resolve(code ?? 1))
    )
    if (brevo.unexpected.length) {
      console.error(
        'Unexpected requests to the Brevo stand-in:\n- ' +
          brevo.unexpected.join('\n- ')
      )
      exitCode = 1
    }
    // A filtered run (a file, -g or --project) checks only its own exit code.
    if (exitCode === 0 && playwrightArgs.length === 0)
      run(['bun', 'e2e/check-results.ts'])
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  exitCode = 1
} finally {
  await teardown()
}
process.exit(exitCode)
