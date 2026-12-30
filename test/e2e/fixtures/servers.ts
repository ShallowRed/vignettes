import type { Page } from '@playwright/test'
import type { CliCase, SeededToken } from './cli-cases.ts'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { sealSession } from 'h3'
import { CLI_ACCOUNTS, tokensFile } from './cli-cases.ts'
import { firstPort } from './ports.ts'

// The ports and the addresses of the servers that playwright.config.ts starts,
// the tokens the seed wrote beside their database, and the session of a persona.

const FIRST_PORT = firstPort()
const ORIGINS_PORT = FIRST_PORT + 1
const SPACES_PORT = FIRST_PORT + 3

export const SERVERS = {
  first: { port: FIRST_PORT, host: `localhost:${FIRST_PORT}`, loopback: `http://127.0.0.1:${FIRST_PORT}`, database: '.data/e2e-pglite' },
  origins: { port: ORIGINS_PORT, host: `app.localhost:${ORIGINS_PORT}`, loopback: `http://127.0.0.1:${ORIGINS_PORT}`, decksHost: `decks.localhost:${ORIGINS_PORT}`, database: '.data/e2e-origins-pglite' },
  spaces: { port: SPACES_PORT, host: `studio.localhost:${SPACES_PORT}`, loopback: `http://127.0.0.1:${SPACES_PORT}`, decksHost: `slides.localhost:${SPACES_PORT}`, database: '.data/e2e-spaces-pglite' },
} as const
export type Server = keyof typeof SERVERS

/** The session secret of both servers, which `signInAsOwner` seals a session with. */
export const SESSION_PASSWORD = 'e2e-session-password-not-a-secret-0000'

/** The studio of the second server, which serves the decks on another origin. */
export const STUDIO = `http://${SERVERS.origins.host}`

export const DECKS = `http://${SERVERS.origins.decksHost}`

/**
 * The third server names the space in its addresses. Its first space, renamed
 * before the server starts, holds the fixture decks; the second, created empty,
 * has the owner of the seed as its owner too. The third is suspended, and
 * belongs to an account of its own. The fourth, which the owner of the seed owns
 * too, holds two decks at most and no image.
 */
export const SPACES = {
  studio: `http://${SERVERS.spaces.host}`,
  decks: `http://${SERVERS.spaces.decksHost}`,
  first: 'atelier',
  second: 'equipe',
  suspended: 'ferme',
  limited: 'complet',
} as const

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

/**
 * Creates a deck in the studio of the second server as the persona `editor`, and
 * gives its slug: `name` and a mark, as a retry
 * holds the decks of the earlier attempt.
 */
export async function createDeck(page: Page, name: string, raw: string): Promise<string> {
  await signInAsEditor(page)
  const slug = `${name}-${randomBytes(3).toString('hex')}`
  const created = await page.evaluate(deck => fetch('/api/presentations', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(deck),
  }).then(response => response.status), { slug, raw })
  expect(created).toBe(201)
  return slug
}

/** Opens the edit page at `path` of the studio of the second server as the persona `editor`, once its editor has loaded. */
export async function openEditor(page: Page, path: string) {
  await signInAsEditor(page)
  await gotoEditor(page, path)
}

/** Opens the edit page at `path` of the studio of the second server in the session of the page, once its editor has loaded. */
export async function gotoEditor(page: Page, path: string) {
  await page.goto(`${STUDIO}${path}`)
  await expectEditorLoaded(page)
}

/** Waits until the edit page shows its editor, and the editor its text. */
export async function expectEditorLoaded(page: Page) {
  await expect(page.getByText('Loading the editor…')).toHaveCount(0)
  await expect(editorFrame(page).locator('.cm-content')).toBeVisible()
  await expect(editorFrame(page).getByText('Loading the editor…')).toHaveCount(0)
}

/** The editor of the edit page, in its frame of the deck origin. */
export function editorFrame(page: Page) {
  return page.frameLocator('iframe[title="Editor of the presentation"]')
}

/**
 * Opens the studio of the first server as the owner of the seed. The production
 * build has no route that signs an owner in, and a token opens no owner session:
 * the test seals the session cookie a sign-in of that account would set.
 */
export async function signInAsOwner(page: Page, baseUrl = `http://${SERVERS.first.host}`) {
  await signInAs(page, CLI_ACCOUNTS.owner, baseUrl)
}

/** Opens a studio as an account of its database. */
export async function signInAs(page: Page, { id, login }: { id: number, login: string }, baseUrl: string) {
  const session = { id: randomUUID(), createdAt: Date.now(), data: { user: { id, login }, activeAt: Date.now() } }
  const event = { context: { sessions: { 'nuxt-session': session } } } as unknown as Parameters<typeof sealSession>[0]
  const sealed = await sealSession(event, { name: 'nuxt-session', password: SESSION_PASSWORD })
  await page.context().addCookies([{ name: 'nuxt-session', value: encodeURIComponent(sealed), url: baseUrl }])
}
