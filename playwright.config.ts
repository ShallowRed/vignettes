import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'
import { CLI_ACCOUNTS, SUSPENSIONS } from './test/e2e/fixtures/cli-cases.ts'
import { DECKS, SERVERS, SESSION_PASSWORD, SPACES, STUDIO } from './test/e2e/fixtures/servers.ts'

// Runs against the production build (`pnpm build` first), on a fresh database
// holding only the fixture decks. A second server serves the decks apart from
// the studio, on two hosts of the loopback that Chromium resolves itself. The routes do not
// depend on the browser: Firefox skips them. A third one names the space in its
// addresses, `setup` writing its spaces before it starts.
function server({ port, loopback, database }: { port: number, loopback: string, database: string }, env: Record<string, string> = {}, setup: string[] = []) {
  return {
    command: [
      `rm -rf ${database} ${database}.lock ${database}.cli-tokens.json`,
      'node scripts/db-migrate.ts',
      'node scripts/content-import.ts --content=test/e2e/fixtures/decks --apply',
      // The accounts and the tokens of `cli.e2e.ts`, drawn at random at each run.
      'node test/e2e/fixtures/cli-seed.ts',
      ...setup,
      'node .output/server/index.mjs',
    ].join(' && '),
    // Playwright follows redirects while it waits. The second server answers a
    // deck address with a redirect to `decks.localhost`, a name the resolver of
    // the system may not know; `/login` answers on every host.
    url: `${loopback}/login`,
    stdout: 'pipe' as const,
    reuseExistingServer: false,
    env: {
      PORT: String(port),
      NUXT_PGLITE_DIR: database,
      NUXT_SESSION_PASSWORD: SESSION_PASSWORD,
      ...env,
    },
  }
}

export default defineConfig({
  testDir: 'test/e2e',
  testMatch: '*.e2e.ts',
  // `playwright.site.config.ts` runs the tests of the documentation site. A
  // project that sets its own `testIgnore` replaces this one.
  testIgnore: 'site/**',
  // A text snapshot holds what several tests compare, whatever their file.
  snapshotPathTemplate: '{testDir}/__snapshots__/{arg}{ext}',
  expect: {
    // The default of Playwright, which `snapshotPathTemplate` would otherwise replace.
    toMatchAriaSnapshot: { pathTemplate: '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}{ext}' },
  },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://${SERVERS.first.host}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testIgnore: ['site/**', 'origins.e2e.ts', 'telemetry.e2e.ts', 'cli.e2e.ts', 'commands.e2e.ts', 'editor.e2e.ts', 'editor-frame.e2e.ts', 'heavy-deck.e2e.ts', 'spaces.e2e.ts', 'tokens.e2e.ts'] },
  ],
  webServer: [
    server(SERVERS.first, {
      // The content token of `cli.e2e.ts`, which the server reads at its start.
      NUXT_CONTENT_TOKEN: 'e2e-content-token-not-a-secret-0000',
    }),
    server(SERVERS.origins, {
      NUXT_STUDIO_URL: STUDIO,
      NUXT_PUBLIC_DECKS_URL: DECKS,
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
    server(SERVERS.spaces, {
      NUXT_SPACE_ADDRESSES: '1',
      NUXT_SPACE_SIGNUP: '1',
      NUXT_STUDIO_URL: SPACES.studio,
      NUXT_PUBLIC_DECKS_URL: SPACES.decks,
      NUXT_PUBLIC_PRIVACY_CONTACT: 'contact@example.org',
      NUXT_PUBLIC_LEGAL_URL: 'https://legal.test/{lang}/docs',
      // The privacy page describes the deletion on a server that erases.
      NUXT_SPACE_PURGE: '1',
      NUXT_BACKUP_RETENTION_DAYS: '38',
    }, [
      // `default`, the name the migration gives, is reserved: the server refuses to start under it.
      `node scripts/space-rename.ts default ${SPACES.first} --title=Atelier`,
      `node scripts/space-create.ts ${SPACES.second} --title=Équipe --owner=github:${CLI_ACCOUNTS.owner.login}`,
      `node scripts/space-create.ts ${SPACES.suspended} --title=Fermé --owner=github:${SUSPENSIONS.spaceOwner.login}`,
      `node scripts/space-create.ts ${SPACES.limited} --title=Complet --owner=github:${CLI_ACCOUNTS.owner.login}`,
      `node scripts/space-limits.ts ${SPACES.limited} --decks=2 --images=0`,
      `node scripts/space-suspension.ts ${SPACES.suspended} on '${SUSPENSIONS.reason}'`,
      `node scripts/account-suspension.ts ${SUSPENSIONS.account.id} on '${SUSPENSIONS.reason}'`,
    ]),
  ],
})
