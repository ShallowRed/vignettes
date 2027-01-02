import type { Page } from '@playwright/test'
import { test as base, expect } from '@playwright/test'
import { createDeck, gotoEditor } from './servers.ts'

// The plugin `missing-messages.client.ts` of the editor writes each key a locale
// lacks once the page carries its flag; a key of the messages of the editor fails the test.
const EDITOR_MESSAGE_MISSING = /^\[i18n\] missing \S+ (?:editor|reference)\./

/** The test of the editor: it fails on a missing message, which a test that expects one takes out of `missingMessages`. */
export const test = base.extend<{ missingMessages: string[] }>({
  missingMessages: [async ({ context }, use) => {
    const missing: string[] = []
    await context.addInitScript(() => {
      (globalThis as { __vignettesMissingMessages?: boolean }).__vignettesMissingMessages = true
    })
    context.on('console', (message) => {
      if (message.type() === 'error' && EDITOR_MESSAGE_MISSING.test(message.text()))
        missing.push(message.text())
    })
    await use(missing)
    expect(missing).toEqual([])
  }, { auto: true }],
})

/** Opens in solo a deck that no one published. */
export async function openNewDeck(page: Page, raw = '---\ntitle: Solo\n---\n\n# Solo\n'): Promise<string> {
  const slug = await createDeck(page, 'solo', raw)
  await gotoEditor(page, `/edit/${slug}?solo`)
  return slug
}
