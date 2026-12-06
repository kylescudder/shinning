import { defineConfig } from '@playwright/test'
export default defineConfig({
  globalSetup: './e2e/setup.ts',
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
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
    trace: 'off'
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 } } }
  ],
  webServer: {
    command: 'bun server/index.ts',
    url: process.env.E2E_BASE_URL!,
    reuseExistingServer: false
  }
})
