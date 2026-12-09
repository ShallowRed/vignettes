import type { Page } from '@playwright/test'
import type { CliCase, SeededToken } from './cli-cases.ts'
import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { tokensFile } from './cli-cases.ts'

// The ports and the addresses of the servers that playwright.config.ts starts,
// the tokens the seed wrote beside their database, and the session of a persona.
// The fixture deck `cadres` frames pages from the loopback address of the first server too.

const FIRST_PORT = 3210
const ORIGINS_PORT = 3211

export const SERVERS = {
  first: { port: FIRST_PORT, host: `localhost:${FIRST_PORT}`, loopback: `http://127.0.0.1:${FIRST_PORT}`, database: '.data/e2e-pglite' },
  origins: { port: ORIGINS_PORT, host: `app.localhost:${ORIGINS_PORT}`, loopback: `http://127.0.0.1:${ORIGINS_PORT}`, decksHost: `decks.localhost:${ORIGINS_PORT}`, database: '.data/e2e-origins-pglite' },
} as const
export type Server = keyof typeof SERVERS

/** The studio of the second server, which serves the decks on another origin. */
export const STUDIO = `http://${SERVERS.origins.host}`

export const DECKS = `http://${SERVERS.origins.decksHost}`

/** The token that fixtures/cli-seed.ts drew for a case, at the start of a server. */
export function token(server: Server, name: CliCase): string {
  const seeded = JSON.parse(readFileSync(tokensFile(SERVERS[server].database), 'utf8')) as Record<string, SeededToken>
  return seeded[name]!.secret
}

/** Opens the studio of the second server as the persona `editor`, of a global role, through the owner token. */
export async function signInAsEditor(page: Page) {
  await page.goto(`${STUDIO}/login`)
  const answered = await page.evaluate(token => fetch('/auth/recette', {
    method: 'POST',
    headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ as: 'editor' }),
    // The redirection after the sign-in would carry the token to a page.
    redirect: 'manual',
  }).then(response => response.type), token('origins', 'owner'))
  expect(answered).toBe('opaqueredirect')
}
