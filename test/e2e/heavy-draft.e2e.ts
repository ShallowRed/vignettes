import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { TABLE_CELL_LIMIT } from '@vignettes/core/deck'
import { signInAsEditor, STUDIO } from './fixtures/servers.ts'

// A draft over the limit of table cells, which the publication refuses, stays
// saved; the server render of its preview refuses it, and the page links to the editor.

const ROWS = Math.ceil(TABLE_CELL_LIMIT / 3)
const table = ['| Région | Année | Ventes |', '| --- | --- | --- |', ...Array.from({ length: ROWS }, (_, row) => `| R${row} | 2026 | ${row} |`)].join('\n')
const deck = (body: string) => `---\ntitle: Tableau lourd\n---\n\n## Ventes\n\n${body}\n`

test('the server render of the preview refuses a draft whose tables hold too many cells', async ({ page }) => {
  await signInAsEditor(page)
  // A server kept between two runs holds the deck of the earlier run.
  const slug = `tableau-lourd-${randomBytes(3).toString('hex')}`
  const answers = await page.evaluate(async ({ slug, light, heavy }) => {
    const send = (method: string, path: string, body: object) => fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(response => response.status)
    return [await send('POST', '/api/presentations', { slug, raw: light }), await send('PUT', `/api/presentations/${slug}`, { raw: heavy })]
  }, { slug, light: deck('Texte.'), heavy: deck(table) })
  expect(answers).toEqual([201, 200])

  const response = await page.goto(`${STUDIO}/slides/${slug}?draft`)
  expect(await response!.text()).toContain('This draft is too heavy to preview')
  await expect(page.getByText('The editor shows the line to fix.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the editor' })).toHaveAttribute('href', `/edit/${slug}`)
})
