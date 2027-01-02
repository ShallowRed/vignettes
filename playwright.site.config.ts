import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'
import { firstPort } from './test/e2e/fixtures/ports.ts'

// Runs on the documentation site generated in `site/.output/public`
// (`mise run test:e2e:site` generates it first), apart from
// `playwright.config.ts`, whose servers hold the production build of the studio.
const PORT = firstPort() + 2
const SITE = `http://localhost:${PORT}`

export default defineConfig({
  testDir: 'test/e2e',
  testMatch: 'site/*.e2e.ts',
  // The pages are static files: no test writes what another one reads.
  fullyParallel: true,
  workers: process.env.CI ? 3 : undefined,
  // The snapshots that the tests of the studio and of the site compare.
  snapshotPathTemplate: '{testDir}/__snapshots__/{arg}{ext}',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: SITE,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node test/e2e/site/serve.ts',
    url: `${SITE}/fr`,
    reuseExistingServer: false,
    env: { PORT: String(PORT) },
  },
})
