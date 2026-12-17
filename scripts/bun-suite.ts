// Runs the Bun test suites and fails if any test failed, was skipped or went
// missing. A run that passes because a file was renamed, moved or emptied must
// not look green, so each suite has a minimum test count (raise it when adding
// tests) and every test file in the repository must belong to a runner.
//
//   TEST_DATABASE_URL=… bun scripts/bun-suite.ts
//
// e2e/run.ts provides the disposable database; use `bun run test`.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'

const SUITES: Record<string, { paths: string[]; minimum: number }> = {
  // Handlers, auth and database integration (needs TEST_DATABASE_URL).
  server: { paths: ['./server'], minimum: 32 },
  // Browser-side helpers.
  client: { paths: ['./client'], minimum: 5 }
}
// Run by Playwright through e2e/run.ts, and checked by e2e/check-results.ts.
const ELSEWHERE = ['e2e']
const REPORTS = 'artifacts/test'

const problems: string[] = []

// Bun finds *.test, *_test, *.spec and *_spec files anywhere it is pointed.
const owners = [
  ...Object.values(SUITES).flatMap((suite) =>
    suite.paths.map((path) => path.replace(/^\.\//, ''))
  ),
  ...ELSEWHERE
]
for await (const found of new Bun.Glob(
  '**/*{.test,_test,.spec,_spec}.{ts,tsx,js,jsx,mjs,cjs}'
).scan('.')) {
  const file = found.replaceAll('\\', '/')
  if (file.split('/').includes('node_modules')) continue
  if (!owners.some((path) => file === path || file.startsWith(`${path}/`)))
    problems.push(`${file} is not in any test suite, so it never runs`)
}

mkdirSync(REPORTS, { recursive: true })
for (const [name, { paths, minimum }] of Object.entries(SUITES)) {
  const report = `${REPORTS}/${name}.xml`
  rmSync(report, { force: true })
  const run = spawnSync(
    'bun',
    ['test', ...paths, '--reporter=junit', `--reporter-outfile=${report}`],
    { stdio: 'inherit' }
  )
  // Bun still exits 0 when it cannot write the report, so a missing report is
  // a failure in its own right.
  if (!existsSync(report)) {
    problems.push(`${name}: no results were written (bun exited ${run.status})`)
    continue
  }
  const totals = readFileSync(report, 'utf8').match(/<testsuites\b[^>]*>/)?.[0]
  const count = (attribute: string) =>
    Number(totals?.match(new RegExp(`\\b${attribute}="(\\d+)"`))?.[1] ?? NaN)
  const tests = count('tests')
  const failed = count('failures')
  const skipped = count('skipped')
  const passed = tests - failed - skipped
  console.log(
    `${name}: ${passed} passed, ${failed} failed, ${skipped} skipped (minimum ${minimum})`
  )
  if (!Number.isFinite(passed))
    problems.push(`${name}: the results could not be read`)
  if (failed) problems.push(`${name}: ${failed} failed`)
  if (skipped) problems.push(`${name}: ${skipped} skipped`)
  if (passed < minimum)
    problems.push(
      `${name}: only ${passed} passed, expected at least ${minimum}`
    )
  if (run.status !== 0)
    problems.push(`${name}: bun test exited ${run.status ?? run.signal}`)
}

if (problems.length) {
  console.error(`\nTest suite incomplete:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
