import type { Locator, Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { expect } from '@playwright/test'
import { openNewDeck, test } from './fixtures/editor.ts'
import { createDeck, DECKS, editorFrame, expectEditorLoaded, gotoEditor, openEditor, STUDIO } from './fixtures/servers.ts'

// The gestures that write the text, on a deck that no case outside this group edits. Each case
// takes its mark away and compares the title to the text it found.

async function titleLine(page: Page) {
  const line = editorFrame(page).locator('.cm-line').filter({ hasText: /^# Écrans/ })
  return { line, text: (await line.textContent())! }
}

// Another tab of the shared draft shows a text once the server holds it: a reload before
// that point would lose it.
async function expectHeldByServer(page: Page, text: string) {
  const other = await page.context().newPage()
  await other.goto(page.url())
  await expectEditorLoaded(other)
  // The line of the other tab carries the caret of the first one, with its name.
  const { line } = await titleLine(other)
  await expect.poll(() => line.evaluate((node) => {
    const copy = node.cloneNode(true) as Element
    copy.querySelectorAll('.cm-ySelectionCaret').forEach(caret => caret.remove())
    return copy.textContent
  })).toBe(text)
  await other.close()
}

async function eraseAtEnd(page: Page, line: Locator, count: number) {
  await line.click()
  await page.keyboard.press('End')
  for (let erased = 0; erased < count; erased++)
    await page.keyboard.press('Backspace')
}

test('a text typed in the shared draft comes back after a reload', async ({ page }) => {
  await openEditor(page, '/edit/ecrans')
  const { line, text } = await titleLine(page)
  const mark = ` ${randomBytes(3).toString('hex')}`
  await line.click()
  await page.keyboard.press('End')
  await page.keyboard.type(mark)
  await expectHeldByServer(page, `${text}${mark}`)

  await page.reload()
  await expectEditorLoaded(page)
  await expect(line).toHaveText(`${text}${mark}`)

  await eraseAtEnd(page, line, mark.length)
  await expectHeldByServer(page, text)
  await page.reload()
  await expectEditorLoaded(page)
  await expect(line).toHaveText(text)
})

/** Saves with ⌘S and waits for the answer of the server: the button is disabled while the request runs too. */
async function saveWithKeyboard(page: Page) {
  const saved = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().includes('/api/presentations/'))
  await page.keyboard.press('ControlOrMeta+s')
  expect((await saved).ok()).toBe(true)
}

test('in solo, ⌘S saves the text, which the reload shows', async ({ page }) => {
  await openEditor(page, '/edit/ecrans?solo')
  const { line, text } = await titleLine(page)
  const save = page.getByRole('button', { name: 'Save' })
  const mark = ` ${randomBytes(3).toString('hex')}`
  await line.click()
  await page.keyboard.press('End')
  await page.keyboard.type(mark)
  await expect(save).toBeEnabled()
  await saveWithKeyboard(page)
  await expect(save).toBeDisabled()

  await page.reload()
  await expect(line).toHaveText(`${text}${mark}`)

  await eraseAtEnd(page, line, mark.length)
  await saveWithKeyboard(page)
  await expect(save).toBeDisabled()
  await page.reload()
  await expect(line).toHaveText(text)
})

test('from the keyboard, saving then publishing keeps the focus on the button', async ({ page }) => {
  await openNewDeck(page)
  await editorFrame(page).locator('.cm-line', { hasText: '# Solo' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' typed')
  for (const name of ['Save', 'Publish']) {
    const command = page.getByRole('button', { name, exact: true })
    await expect(command).toBeEnabled()
    await command.press('Enter')
    await expect(page.getByText(name === 'Save' ? 'Draft saved' : 'Published', { exact: true }).first()).toBeVisible()
    await expect(command).toBeDisabled()
    await expect(command).toBeFocused()
  }
})

test('in solo, a text typed while the server publishes stays to publish', async ({ page }) => {
  const slug = await openNewDeck(page)
  const publish = page.getByRole('button', { name: 'Publish', exact: true })
  let answer = () => {}
  const held = new Promise<void>((resolve) => {
    answer = resolve
  })
  await page.route(`**/api/presentations/${slug}/publish`, async (route) => {
    await held
    await route.continue()
  })
  await publish.click()
  await expect(publish).toBeDisabled()
  await editorFrame(page).locator('.cm-line', { hasText: '# Solo' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' typed')
  answer()
  await expect(page.getByText('Published', { exact: true }).first()).toBeVisible()
  await expect(publish).toBeEnabled()
})

test('until the shared draft arrives, the editor compares the draft it loaded with the version of the visitors', async ({ page }) => {
  const slug = await openNewDeck(page)
  const publish = page.getByRole('button', { name: 'Publish', exact: true })
  await publish.click()
  await expect(page.getByText('Published', { exact: true }).first()).toBeVisible()

  // The connection of the shared draft opens, and never brings its text.
  let connections = 0
  await page.routeWebSocket(/collab/, () => {
    connections++
  })
  await page.goto(`${STUDIO}/edit/${slug}`)
  await expect.poll(() => connections).toBeGreaterThan(0)
  await expect(publish.getByRole('tooltip')).toHaveText(/^Visitors see this draft, published as version 1 on/)

  await gotoEditor(page, `/edit/${slug}?solo`)
  await editorFrame(page).locator('.cm-line', { hasText: '# Solo' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' typed')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Draft saved', { exact: true }).first()).toBeVisible()
  await page.goto(`${STUDIO}/edit/${slug}`)
  await expect(publish).toHaveAttribute('aria-disabled', 'true')
  await expect(publish.getByRole('tooltip')).toHaveText(/^Visitors see version 1, published on/)
})

test('a private presentation whose draft changed says who can open its link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const slug = await openNewDeck(page, '---\ntitle: Solo\n---\n\n# Solo\n\n::Fragments\n- One\n- Two\n::\n')
  const share = page.getByRole('banner').getByRole('button', { name: 'Share', exact: true })
  const copyLink = page.getByRole('button', { name: 'Copy the link' })
  await share.click()
  await copyLink.click()
  await expect(page.getByText('Presentation never published: the link will work once you publish it. Private presentation: only the people who have access will be able to open it with this link.', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(copyLink).toHaveCount(0)

  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Present', exact: true })).toBeVisible()
  await editorFrame(page).locator('.cm-line', { hasText: '# Solo' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' typed')
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).not.toHaveAttribute('aria-disabled')

  // The bar stays inside its pane, with the button of the steps of the slide too.
  const bar = page.getByRole('toolbar', { name: 'Preview controls' })
  await expect(bar.getByRole('button', { name: 'Show the items one by one' })).toBeVisible()
  for (const width of [1440, 1240, 1010]) {
    await page.setViewportSize({ width, height: 800 })
    await expect.poll(() => bar.evaluate(element => window.innerWidth - element.getBoundingClientRect().right)).toBeGreaterThan(0)
    await expect(bar.getByText('Present', { exact: true })).toBeVisible()
  }

  await page.setViewportSize({ width: 390, height: 664 })
  await share.click()
  await expect(page.locator(':focus').getByRole('textbox', { name: 'Link' })).toBeInViewport({ ratio: 1 })
  await copyLink.click()
  await expect(page.getByText('Private presentation: only the people who have access will be able to open it with this link.', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${DECKS}/slides/${slug}`)
})

test('in solo, a publication whose save is refused speaks of the draft', async ({ page }) => {
  const slug = await openNewDeck(page)
  await page.evaluate(slug => fetch(`/api/presentations/${slug}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ raw: '---\ntitle: Solo\n---\n\n# Other\n' }) }), slug)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Someone saved this draft in the meantime').first()).toBeVisible()
})

for (const [reason, statusCode, message] of [
  ['another person published the deck', 409, 'Someone else published this presentation in the meantime. Read the online version, then publish again.'],
  ['the person publishes too much at once', 429, 'The server is already reading several of your presentations. Try again in a few minutes.'],
  ['the server reads other decks', 503, 'The server is busy reading other presentations. Try again in a moment.'],
] as const) {
  test(`a publication refused because ${reason} says so`, async ({ page }) => {
    const slug = await openNewDeck(page)
    await page.route(`**/api/presentations/${slug}/publish`, route => route.fulfill({ status: statusCode, json: { statusCode } }))
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByLabel(/^Notifications/).getByText(message)).toBeVisible()
  })
}

for (const [mode, query] of [['shared', ''], ['solo', '?solo']]) {
  test(`in the ${mode} mode, Mod-z undoes the last keystroke`, async ({ page }) => {
    await openEditor(page, `/edit/ecrans${query}`)
    const { line, text } = await titleLine(page)
    await line.click()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await expect(line).toHaveText(`${text}!`)
    await page.keyboard.press('ControlOrMeta+z')
    await expect(line).toHaveText(text)
  })
}

for (const [mode, query] of [['shared', ''], ['solo', '?solo']]) {
  test(`in the ${mode} mode, the notice of a slide deleted in the outline brings it back`, async ({ page }) => {
    await openEditor(page, `/edit/ecrans${query}`)
    const title = 'Galerie sur un écran'
    const heading = editorFrame(page).locator('.cm-line', { hasText: `## ${title}` })
    await editorFrame(page).getByRole('button', { name: 'Outline' }).click()
    await editorFrame(page).getByRole('button', { name: `Actions of “${title}”` }).click()
    await editorFrame(page).getByRole('menuitem', { name: 'Delete' }).click()
    await expect(heading).toHaveCount(0)
    await editorFrame(page).getByRole('button', { name: 'Undo' }).click()
    await expect(heading).toHaveCount(1)
  })
}

test('a deck opens with the caret on its first slide, where a button pressed before any click writes', async ({ page }) => {
  const slug = await createDeck(page, 'ouverture', '---\ntitle: Ouverture\n---\n\n# Bilan\n')
  await gotoEditor(page, `/edit/${slug}`)
  await editorFrame(page).getByRole('button', { name: 'Bold' }).click()
  await expect(editorFrame(page).locator('.cm-line')).toHaveText(['---', 'title: Ouverture', '---', '', '# **text**Bilan', ''])
})

test('Tab goes from one text of a slide template to the next, and leaves its settings whole', async ({ page }) => {
  await openNewDeck(page)
  await editorFrame(page).getByRole('button', { name: 'Slide', exact: true }).click()
  await editorFrame(page).getByRole('button', { name: 'Media + text' }).click()
  for (const text of ['Bilan', 'Trois écrans.', 'Une vue']) {
    await page.keyboard.type(text)
    await page.keyboard.press('Tab')
  }
  await page.keyboard.type('!')
  await expect(editorFrame(page).locator('.cm-content')).toContainText('### Bilan:layout{media="right" size="1/2" src="/images/placeholder.svg" alt="Une vue"}Trois écrans.')
})

test('speaker notes inserted at the end of a list start after a blank line', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Solo\n---\n\n# Solo\n\n- One\n- Two\n')
  await editorFrame(page).locator('.cm-line', { hasText: '- Two' }).click()
  await page.keyboard.press('End')
  await editorFrame(page).getByRole('button', { name: 'Insert' }).click()
  await editorFrame(page).getByRole('option', { name: /^Speaker notes/ }).click()
  await expect.poll(async () => {
    const lines = await editorFrame(page).locator('.cm-line').allTextContents()
    return lines.slice(lines.indexOf('- Two'), lines.indexOf('- Two') + 3)
  }).toEqual(['- Two', '', '::Notes'])
})

test('in the frontmatter, Enter opens the next item of a list and an apostrophe stays in its value', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Solo\nbrand:\n  operatorAlt: \'Logo: Solo\'\n  ministry:\n    - One\n---\n\n# Solo\n')
  await editorFrame(page).locator('.cm-line', { hasText: '- One' }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Two')
  await editorFrame(page).locator('.cm-line', { hasText: 'operatorAlt:' }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.type(' l\'été')
  await expect.poll(async () => (await editorFrame(page).locator('.cm-line').allTextContents()).slice(2, 8)).toEqual(['brand:', '  operatorAlt: \'Logo: Solo l\'\'été\'', '  ministry:', '    - One', '    - Two', '---'])
})

for (const [mode, query, text] of [['shared', '', 'Capture a snapshot of the draft'], ['solo', '?solo', 'Save the draft and capture a snapshot']]) {
  test(`in the ${mode} mode, the help gives what Mod-s does`, async ({ page }) => {
    await openEditor(page, `/edit/ecrans${query}`)
    await editorFrame(page).getByRole('button', { name: 'Help', exact: true }).click()
    const help = editorFrame(page).getByRole('dialog', { name: 'Help' })
    await help.getByRole('tab', { name: 'Shortcuts' }).click()
    await expect(help.getByText(text!, { exact: true })).toBeVisible()
  })
}
