import { defineConfig, devices } from '@playwright/test'
const ci = !!process.env.CI
export default defineConfig({
  globalSetup: './e2e/setup.ts',
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  // A committed test.only, or a test that passes only on a retry, fails CI.
  forbidOnly: ci,
  failOnFlakyTests: ci,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'artifacts/e2e/report' }],
    ['json', { outputFile: 'artifacts/e2e/results.json' }]
  ],
  outputDir: 'artifacts/e2e/results',
  use: {
    baseURL: process.env.E2E_BASE_URL,
    storageState: 'artifacts/e2e/auth.json',
    screenshot: 'on',
    // Off: tests type passwords into the real sign-in form, and a trace would
    // keep them. Failures keep their screenshot and page snapshot instead.
    trace: 'off'
  },
  // Project names must match PROJECTS in e2e/run.ts.
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 } } },
    // WebKit at iPhone size: not iOS Safari, but WebKit's engine and touch.
    { name: 'iphone', use: { ...devices['iPhone 15 Pro Max'] } }
  ],
  webServer: {
    command: 'bun server/index.ts',
    url: process.env.E2E_BASE_URL!,
    reuseExistingServer: false
  }
})
