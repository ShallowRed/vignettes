import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

// Runs against the production build (`pnpm build` first), on a fresh database
// holding only the fixture decks. A second server serves the decks apart from
// the studio, on two hosts of the loopback that Chromium resolves itself. The routes do not
// depend on the browser: Firefox skips them.
const port = 3210
const database = '.data/e2e-pglite'
const originsPort = 3211

function server(port: number, database: string, env: Record<string, string> = {}) {
  return {
    command: [
      `rm -rf ${database} ${database}.lock ${database}.cli-tokens.json`,
      'node scripts/db-migrate.ts',
      'node scripts/content-import.ts --content=test/e2e/fixtures/decks --apply',
      // The accounts and the tokens of `cli.e2e.ts`, drawn at random at each run.
      'node test/e2e/fixtures/cli-seed.ts',
      'node .output/server/index.mjs',
    ].join(' && '),
    // Playwright follows redirects while it waits. The second server answers a
    // deck address with a redirect to `decks.localhost`, a name Node resolves
    // through the DNS of the CI container; `/login` answers on every host.
    url: `http://127.0.0.1:${port}/login`,
    stdout: 'pipe' as const,
    reuseExistingServer: !process.env.CI,
    env: {
      PORT: String(port),
      NUXT_PGLITE_DIR: database,
      NUXT_SESSION_PASSWORD: 'e2e-session-password-not-a-secret-0000',
      ...env,
    },
  }
}

export default defineConfig({
  testDir: 'test/e2e',
  testMatch: '*.e2e.ts',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testIgnore: ['origins.e2e.ts', 'telemetry.e2e.ts', 'cli.e2e.ts', 'editor.e2e.ts'] },
  ],
  webServer: [
    server(port, database, {
      // The content token of `cli.e2e.ts`, which the server reads at its start.
      NUXT_CONTENT_TOKEN: 'e2e-content-token-not-a-secret-0000',
    }),
    server(originsPort, '.data/e2e-origins-pglite', {
      NUXT_STUDIO_URL: `http://app.localhost:${originsPort}`,
      NUXT_PUBLIC_DECKS_URL: `http://decks.localhost:${originsPort}`,
      // The features on trial open on this server, as on staging.
      NUXT_RECETTE_ENABLED: '1',
      // Hosts that `telemetry.e2e.ts` intercepts.
      NUXT_PUBLIC_UMAMI_HOST: 'https://stats.test',
      NUXT_PUBLIC_UMAMI_STUDIO_WEBSITE_ID: 'studio-website',
      NUXT_PUBLIC_UMAMI_DECKS_WEBSITE_ID: 'decks-website',
      NUXT_PUBLIC_UMAMI_RETENTION_MONTHS: '25',
      NUXT_PUBLIC_ERROR_TRACKING_DSN: 'https://key@errors.test/1',
      NUXT_PUBLIC_ERROR_TRACKING_TRACES_SAMPLE_RATE: '0.1',
    }),
  ],
})
