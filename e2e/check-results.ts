// Fails a full browser run that passed only because tests went missing, were
// skipped or needed a retry. Raise MINIMUM_TESTS when adding journeys.
//
// e2e/run.ts runs this after every unfiltered Playwright run.
import { readFile } from 'node:fs/promises'

// Every test runs in the desktop, mobile and iphone projects.
const MINIMUM_TESTS = 81

const RESULTS = 'artifacts/e2e/results.json'
let stats: {
  expected: number
  unexpected: number
  skipped: number
  flaky: number
}
try {
  ;({ stats } = JSON.parse(await readFile(RESULTS, 'utf8')))
} catch {
  console.error(`Browser suite incomplete: ${RESULTS} is missing or unreadable`)
  process.exit(1)
}
const problems = [
  stats.unexpected && `${stats.unexpected} failed`,
  stats.skipped && `${stats.skipped} skipped`,
  stats.flaky && `${stats.flaky} flaky`,
  !(stats.expected >= MINIMUM_TESTS) &&
    `only ${stats.expected} passed, expected at least ${MINIMUM_TESTS}`
].filter(Boolean)
console.log(
  `Browser results: ${stats.expected} passed, ${stats.unexpected} failed, ${stats.skipped} skipped, ${stats.flaky} flaky (minimum ${MINIMUM_TESTS})`
)
if (problems.length) {
  console.error('Browser suite incomplete: ' + problems.join(', '))
  process.exit(1)
}
