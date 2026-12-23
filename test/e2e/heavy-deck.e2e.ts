import type { Page, Response } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { createDeck, DECKS, gotoEditor, STUDIO } from './fixtures/servers.ts'

// A text that the reading thread of the server cannot read (docs/decisions/0036):
// its page says so, its publication is refused, and the server goes on answering
// the other requests.

/** Signs in and saves the draft of a new deck, and answers its slug. */
async function saveDraft(page: Page, body: string): Promise<string> {
  const deck = (body: string) => `---\ntitle: Texte lourd\n---\n\n# Texte lourd\n\n${body}`
  const slug = await createDeck(page, 'texte-lourd', deck('Texte.'))
  const saved = await page.evaluate(({ slug, raw }) => fetch(`/api/presentations/${slug}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ raw }) }).then(response => response.status), { slug, raw: deck(body) })
  expect(saved).toBe(200)
  return slug
}

async function expectTooHeavy(page: Page, slug: string, response: Response | null) {
  expect(response!.status()).toBe(422)
  await expect(page.getByRole('heading', { name: 'This presentation is too heavy' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the editor' })).toHaveAttribute('href', `/edit/${slug}`)
}

test('the page of a draft with a deep nesting says so', async ({ page }) => {
  const slug = await saveDraft(page, `${'> '.repeat(2000)}a\n`)
  await expectTooHeavy(page, slug, await page.goto(`${STUDIO}/slides/${slug}?draft`))
})

test('the page of a draft with too many elements says so, and the server answers another page while it reads the draft', async ({ page, request }) => {
  const other = () => request.get(`${DECKS}/slides/composants`).then(response => response.status())
  expect(await other()).toBe(200)
  // The server refuses at once a text it could not read a moment ago: this one is new at each run. Each run
  // spends reading time of the account (`reading-queue.ts`), which a server kept between many runs refuses.
  const slug = await saveDraft(page, `- ${randomUUID()}\n${'- a\n'.repeat(24_000)}`)
  const address = `${STUDIO}/slides/${slug}?draft`
  const asked = page.waitForRequest(address)
  const start = performance.now()
  const reading = { ms: 0 }
  const draft = page.goto(address, { waitUntil: 'commit' }).finally(() => reading.ms = performance.now() - start)
  await asked
  let longest = 0
  do {
    const sent = performance.now()
    expect(await other()).toBe(200)
    longest = Math.max(longest, performance.now() - sent)
  } while (!reading.ms)
  // A server that the reading blocks keeps the other page waiting as long as the draft.
  expect(longest).toBeLessThan(reading.ms / 2)
  await expectTooHeavy(page, slug, await draft)
})

test('the page of a published deck too heavy says so to a visitor, at its alias too', async ({ page }) => {
  const response = await page.goto(`${DECKS}/p/lourd`)
  expect(response!.status()).toBe(422)
  await expect(page.getByRole('heading', { name: 'This presentation is too heavy' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the editor' })).toHaveCount(0)
})

test('the editor says why the server refuses to publish a deck too heavy', async ({ page }) => {
  const slug = await saveDraft(page, `${'> '.repeat(300)}a\n`)
  await gotoEditor(page, `/edit/${slug}?solo`)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('The server could not read this presentation').first()).toBeVisible()
})
