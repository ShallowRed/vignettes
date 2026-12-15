import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { DECKS, signInAsEditor, STUDIO } from './fixtures/servers.ts'

// A text that the reading thread of the server cannot read (docs/decisions/0036):
// its page says so, and the server goes on answering the other requests.

const deck = (body: string) => `---\ntitle: Texte lourd\n---\n\n# Texte lourd\n\n${body}`

for (const [name, body] of [['too many elements', '- a\n'.repeat(24_000)], ['a deep nesting', `${'> '.repeat(2000)}a\n`]] as const) {
  test(`the page of a draft with ${name} says so while the server answers another page`, async ({ page, request }) => {
    await signInAsEditor(page)
    // A server kept between two runs holds the deck of the earlier run.
    const slug = `texte-lourd-${randomBytes(3).toString('hex')}`
    const answers = await page.evaluate(async ({ slug, light, heavy }) => {
      const send = (method: string, path: string, body: object) => fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(response => response.status)
      return [await send('POST', '/api/presentations', { slug, raw: light }), await send('PUT', `/api/presentations/${slug}`, { raw: heavy })]
    }, { slug, light: deck('Texte.'), heavy: deck(body) })
    expect(answers).toEqual([201, 200])

    const draft = page.goto(`${STUDIO}/slides/${slug}?draft`)
    const other = await request.get(`${DECKS}/slides/composants`)
    expect(other.status()).toBe(200)
    const response = await draft
    expect(response!.status()).toBe(422)
    await expect(page.getByRole('heading', { name: 'This presentation is too heavy' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open the editor' })).toHaveAttribute('href', `/edit/${slug}`)
  })
}
