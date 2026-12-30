import type { Locator, Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { dragFile, recordDrags } from './fixtures/file-drag.ts'
import { FRAMED_PAGE, serveFramedPage } from './fixtures/framed-page.ts'
import { createDeck, DECKS, editorFrame, expectEditorLoaded, gotoEditor, openEditor, signInAsEditor, STUDIO } from './fixtures/servers.ts'

// The plugin `missing-messages.client.ts` of the editor writes each key a locale
// lacks once the page carries its flag; a key of the messages of the editor fails the test.
const EDITOR_MESSAGE_MISSING = /^\[i18n\] missing \S+ (?:editor|reference)\./
let missingMessages: string[] = []

test.beforeEach(async ({ context }) => {
  missingMessages = []
  await context.addInitScript(() => {
    (globalThis as { __vignettesMissingMessages?: boolean }).__vignettesMissingMessages = true
  })
  context.on('console', (message) => {
    if (message.type() === 'error' && EDITOR_MESSAGE_MISSING.test(message.text()))
      missingMessages.push(message.text())
  })
})

test.afterEach(() => {
  expect(missingMessages).toEqual([])
})

test('the page writes a key of the editor that its locale lacks', async ({ page }) => {
  await openEditor(page, '/edit/composants?solo')
  await page.evaluate(() => {
    const app = (document.querySelector('#__nuxt') as { __vue_app__?: { config: { globalProperties: { $t: (key: string) => string } } } } | null)!.__vue_app__!
    app.config.globalProperties.$t('editor.zz-missing')
  })
  await expect.poll(() => missingMessages).toEqual(['[i18n] missing en editor.zz-missing'])
  missingMessages = []
})

// The preview of the editor, which draws a slide again once its text changes.

test('a frame of the slide on screen loads again once the text of the slide changes', async ({ page }) => {
  await serveFramedPage(page)
  await signInAsEditor(page)
  await page.goto(`${STUDIO}/edit/cadres`)

  // The caret in the slide opens it in the preview, and Reveal loads its frame.
  await editorFrame(page).locator('.cm-line', { hasText: '## Page intégrée' }).click()
  const slide = editorFrame(page).locator('.reveal .slides section.present')
  await expect(slide.locator('iframe')).toHaveAttribute('src', FRAMED_PAGE)

  // A retry holds the title of the earlier attempt.
  const mark = randomBytes(3).toString('hex')
  await page.keyboard.press('End')
  await page.keyboard.type(` ${mark}`)
  await expect(slide.locator('h2')).toContainText(mark)
  await expect(slide.locator('iframe')).toHaveAttribute('src', FRAMED_PAGE)
})

test('a slide drawn again keeps its place while the preview stays on its slide', async ({ page }) => {
  await serveFramedPage(page)
  await signInAsEditor(page)
  await page.goto(`${STUDIO}/edit/cadres`)

  const heading = editorFrame(page).locator('.cm-line', { hasText: '## Page intégrée' })
  await heading.click()
  const slide = editorFrame(page).locator('.reveal .slides section.present')
  await expect(slide.locator('iframe')).toHaveAttribute('src', FRAMED_PAGE)
  await page.getByRole('button', { name: 'Follow the slide under the cursor' }).click()

  // The slide on screen stays on screen, with its frame.
  const mark = randomBytes(3).toString('hex')
  await heading.click()
  await page.keyboard.press('End')
  await page.keyboard.type(` ${mark}`)
  await expect(slide.locator('h2')).toContainText(mark)
  await expect(slide.locator('iframe')).toHaveAttribute('src', FRAMED_PAGE)

  // The slide before it stays hidden.
  await editorFrame(page).locator('.cm-line', { hasText: '## Quatre' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(` ${mark}`)
  await expect(editorFrame(page).locator('.reveal .slides section', { hasText: `Quatre ${mark}` })).toBeHidden()
  await expect(slide.locator('h2')).toContainText('Page intégrée')
})

test('the list of problems names the missing images of every slide and of the front matter, and drops one once its address is right', async ({ page }) => {
  const absent = (digit: string) => `/media/${digit.repeat(32)}.png`
  // The host of the last image never answers.
  await page.route('https://lent.example/**', () => {})
  const slug = await createDeck(page, 'images', `---
title: Images
backgrounds:
  h1: ${absent('1')}
---

# Images

![Présente](/images/placeholder\\-dark.svg)

## Deux

<!-- photo --> <img src="${absent('2')}">

<!-- ![En réserve](${absent('3')}) -->

## Trois

![Absente][plan]

[plan]: ${absent('4')}

![Lente](https://lent.example/photo.png)
`)
  await gotoEditor(page, `/edit/${slug}`)
  const problems = editorFrame(page).getByRole('list', { name: 'Problems in the text' }).getByRole('button', { name: 'image not found' })
  await expect(problems).toHaveText(['Line 4: image not found', 'Line 13: image not found', 'Line 21: image not found'])

  await editorFrame(page).locator('.cm-line', { hasText: '[plan]:' }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.type('[plan]: /images/placeholder.svg')
  await expect(problems).toHaveText(['Line 4: image not found', 'Line 13: image not found'])
})

test('the list of problems places on its line an alias of a YAML head, which the render refuses', async ({ page }) => {
  await signInAsEditor(page)
  await page.goto(`${STUDIO}/edit/cadres`)
  const end = editorFrame(page).locator('.cm-line', { hasText: '## Fin' })
  await end.click()
  await page.keyboard.press('End')
  for (const line of ['', '::Columns', '---', 'first: &a Ventes', 'other: *a', '---', 'Texte', '::']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(line)
    // Closes the list of suggestions, which would take the Enter key.
    await page.keyboard.press('Escape')
  }

  const lines = await editorFrame(page).locator('.cm-line').allTextContents()
  const alias = lines.indexOf('other: *a') + 1
  const issues = editorFrame(page).getByRole('list', { name: 'Problems in the text' })
  await expect(issues).toContainText('Preview not updated')
  await issues.locator('[tabindex="0"]').focus()
  await expect(editorFrame(page).getByRole('tooltip').filter({ hasText: 'The preview shows the last readable version' })).toHaveText('The preview shows the last readable version: fix first the lines listed beside this message.')
  await editorFrame(page).locator('.cm-content').focus()
  await expect(issues.getByRole('button', { name: `Line ${alias}: attributes of “Columns” to fix` })).toBeVisible()

  // The deck the other cases open stays readable.
  for (let row = 0; row < 8; row++)
    await page.keyboard.press('Shift+ArrowUp')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Backspace')
  await expect(editorFrame(page).getByText('Preview not updated')).toBeHidden()
})

test('the pane colors the names of the blocks and the keys of a YAML head, and dims its `---` like a separator', async ({ page }) => {
  await signInAsEditor(page)
  await page.goto(`${STUDIO}/edit/cadres`)
  const end = editorFrame(page).locator('.cm-line', { hasText: '## Fin' })
  await end.click()
  await page.keyboard.press('End')
  const typed = ['', '::::Columns', ':::Column', '::Chart', '---', 'alt: Ventes', '---', '::', ':::', '::::']
  for (const line of typed) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(line)
    await page.keyboard.press('Escape')
  }

  const line = (text: string) => editorFrame(page).locator('.cm-line').filter({ hasText: new RegExp(`^${text}$`) })
  await expect(line('::::Columns').locator('.cm-mdc-name')).toHaveText('::::Columns')
  await expect(line('alt: Ventes').locator('.cm-yaml-key')).toHaveText('alt')
  // The first two are the `---` of the frontmatter; the last two are those of the head.
  const dashes = line('---')
  await expect(dashes).toHaveCount(4)
  const separator = await dashes.first().locator('span').evaluate(node => getComputedStyle(node).color)
  for (const index of [1, 2, 3])
    await expect(dashes.nth(index).locator('span')).toHaveCSS('color', separator)
  await expect(dashes.nth(1).locator('span')).toHaveCSS('font-weight', '400')

  // The deck the other cases open stays as it was.
  for (let row = 0; row < typed.length; row++)
    await page.keyboard.press('Shift+ArrowUp')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Backspace')
  await expect(line('alt: Ventes')).toHaveCount(0)
})

test('the preview colors a code block without a request to the server', async ({ page }) => {
  const requested: string[] = []
  page.on('request', request => requested.push(new URL(request.url()).pathname))
  await openEditor(page, '/edit/composants?solo')
  await expect(editorFrame(page).locator('.reveal .code-key').first()).toBeAttached()
  expect(requested.filter(path => path.startsWith('/api/_mdc'))).toEqual([])
})

test('a deck of the minimal theme offers the icons without the pictograms', async ({ page }) => {
  await signInAsEditor(page)
  await page.goto(`${STUDIO}/edit/mise-en-page-minimal`)
  await editorFrame(page).getByRole('button', { name: 'Icons' }).click()
  const panel = editorFrame(page).getByRole('dialog', { name: 'Icons' })
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('tab')).toHaveCount(0)
  await expect(panel.getByText('Pictograms')).toHaveCount(0)
})

// The edit page of the studio, as its accessibility tree reads it. The snapshot of
// the bar of the preview reads the date of the last publication as a pattern.

for (const [mode, query] of [['shared', ''], ['solo', '?solo']]) {
  test(`the ${mode} edit page keeps its header and its source pane`, async ({ page }) => {
    await openEditor(page, `/edit/composants${query}`)
    await expect(page.getByRole('banner')).toMatchAriaSnapshot({ name: `${mode}-header.aria.yml` })
    await expect(editorFrame(page).getByRole('region', { name: 'Presentation source' })).toMatchAriaSnapshot({ name: `${mode}-source.aria.yml` })
    await expect(page.getByRole('toolbar', { name: 'Preview controls' })).toMatchAriaSnapshot({ name: `${mode}-preview-bar.aria.yml` })
  })
}

test('the menu “Insert” keeps its entries', async ({ page }) => {
  await openEditor(page, '/edit/composants?solo')
  await editorFrame(page).getByRole('button', { name: 'Insert' }).click()
  await expect(editorFrame(page).getByRole('dialog', { name: 'Insert' })).toMatchAriaSnapshot({ name: 'insert-menu.aria.yml' })
})

test('the panel “Properties” keeps the attributes of the component under the cursor', async ({ page }) => {
  await openEditor(page, '/edit/composants?solo')
  await editorFrame(page).locator('.cm-line', { hasText: '::Quote{' }).click()
  await editorFrame(page).getByRole('button', { name: 'Properties' }).click()
  await expect(editorFrame(page).getByRole('dialog', { name: 'Properties' })).toMatchAriaSnapshot({ name: 'properties-panel.aria.yml' })
})

test('the list of problems of a deck in fault keeps its entries', async ({ page }) => {
  await openEditor(page, '/edit/composant-en-faute')
  await expect(editorFrame(page).getByRole('list', { name: 'Problems in the text' })).toMatchAriaSnapshot({ name: 'problems.aria.yml' })
})

test('the studio exports a deck in fault as a PDF and as a PowerPoint file at once', async ({ page }) => {
  await page.goto(`${DECKS}/slides/hostile`)
  await expect(page.locator('.deck-veil')).toBeHidden()

  await page.locator('.deck-controls').hover()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exporter en PowerPoint' }).click()
  expect((await download).suggestedFilename()).toBe('deck-hostile.pptx')

  await page.locator('.deck-controls').hover()
  await page.getByRole('button', { name: 'Imprimer ou exporter en PDF' }).click()
  await expect(page).toHaveURL(url => url.search === '?print-pdf')
  await expect(page.locator('html')).toHaveClass(/\breveal-print\b/)
})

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

/** Opens in solo a deck that no one published. */
async function openNewDeck(page: Page, raw = '---\ntitle: Solo\n---\n\n# Solo\n'): Promise<string> {
  const slug = await createDeck(page, 'solo', raw)
  await gotoEditor(page, `/edit/${slug}?solo`)
  return slug
}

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

// A row of the outline renders again only when what it shows changes: a click
// and F2 still reach its slide once a text typed above it has moved the slide.
test('a click and F2 on a row of the outline reach its slide after a text typed above it', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Solo\n---\n\n# Solo\n\nIntro.\n\n---\n\n## Deux\n\n---\n\n## Trois\n')
  await editorFrame(page).getByRole('button', { name: 'Outline' }).click()
  await editorFrame(page).locator('.cm-line', { hasText: 'Intro.' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('abcdef')
  await editorFrame(page).getByLabel('Slide 3: Trois', { exact: true }).click()
  await expect(editorFrame(page).getByLabel('Slide 3: Trois', { exact: true })).toHaveAttribute('aria-current', 'true')

  await editorFrame(page).locator('.cm-line', { hasText: 'Intro.' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('gh')
  await editorFrame(page).getByLabel('Slide 3: Trois', { exact: true }).focus()
  await page.keyboard.press('F2')
  await expect(editorFrame(page).getByRole('textbox', { name: 'Title of the slide' })).toHaveValue('Trois')
})

test('the outline shows its slides as thumbnails that follow the text, and keeps the choice after a reload', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Solo\n---\n\n# Solo\n\nIntro.\n\n---\n\n## Deux\n\n---\n\n## Trois\n')
  await editorFrame(page).getByRole('button', { name: 'Outline' }).click()
  await editorFrame(page).getByRole('button', { name: 'Show thumbnails' }).click()
  const thumbnail = (title: string) => editorFrame(page).getByLabel(`Slide ${title}`, { exact: true }).locator('.outline-thumbnail')
  await expect(thumbnail('2: Deux')).toContainText('Deux')
  await expect(thumbnail('3: Trois')).toContainText('Trois')

  await editorFrame(page).locator('.cm-line', { hasText: '## Deux' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' et demi')
  await expect(thumbnail('2: Deux et demi')).toContainText('Deux et demi')
  // The copies of the slides leave the ids of the preview to the preview.
  await expect(editorFrame(page).locator('.outline-thumbnail [id]')).toHaveCount(0)

  await page.reload()
  await expect(thumbnail('3: Trois')).toContainText('Trois')
  await editorFrame(page).getByRole('button', { name: 'Show titles' }).click()
  await expect(editorFrame(page).locator('.outline-thumbnail')).toHaveCount(0)
  await expect(editorFrame(page).getByLabel('Slide 3: Trois', { exact: true })).toBeVisible()
})

test('a component that fails is listed once when the outline draws its slide too', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Solo\n---\n\n# Solo\n\n:icon-inline{:name="3"}\n')
  const problem = editorFrame(page).getByText('component “icon-inline” not shown')
  await expect(problem).toHaveCount(1)
  await editorFrame(page).getByRole('button', { name: 'Outline' }).click()
  await editorFrame(page).getByRole('button', { name: 'Show thumbnails' }).click()
  await expect(editorFrame(page).locator('.outline-thumbnail')).toContainText('Solo')
  await expect(problem).toHaveCount(1)
})

test('a thumbnail of the outline spaces the punctuation of a French deck as its slide does', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Bilan\nlang: fr\n---\n\n# Bilan : « juin »\n')
  const spaced = /^Bilan\u202F: «\u202Fjuin\u202F»$/
  await expect(editorFrame(page).locator('.reveal.ready .slides section.present h1')).toHaveText(spaced)
  await editorFrame(page).getByRole('button', { name: 'Outline' }).click()
  await editorFrame(page).getByRole('button', { name: 'Show thumbnails' }).click()
  await expect(editorFrame(page).locator('[data-row="0.0"] .outline-thumbnail h1')).toHaveText(spaced)
})

test('the thumbnails of the outline show the bloc marque on the slides that carry it', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Bilan\ntheme: dsfr\nbrand:\n  ministry: Culture\n---\n\n# Bilan\n\n---\n\n## Suite\n\n---\n\n## Fin\n')
  await editorFrame(page).getByRole('button', { name: 'Outline' }).click()
  await editorFrame(page).getByRole('button', { name: 'Show thumbnails' }).click()
  const thumbnails = editorFrame(page).locator('.outline-thumbnail')
  await expect(thumbnails.nth(2)).toContainText('Fin')
  await expect(thumbnails.nth(0)).toContainText('Culture')
  await expect(editorFrame(page).locator('.outline-thumbnail .slide-brand')).toHaveCount(1)

  await editorFrame(page).locator('.cm-line', { hasText: 'ministry:' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('\nslides: all')
  await expect(editorFrame(page).getByRole('listbox', { name: 'Completions' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(editorFrame(page).locator('.outline-thumbnail .slide-brand')).toHaveCount(3)
})

test('the layout panel measures a slide with the bloc marque only where the deck shows it', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Bilan\ntheme: dsfr\nbrand:\n  ministry: Culture\n---\n\n# Bilan\n\n---\n\n## Suite\n\nTexte.\n')
  const probe = editorFrame(page).locator('.layout-probe')
  await editorFrame(page).locator('.cm-line', { hasText: 'Texte.' }).click()
  await editorFrame(page).getByRole('button', { name: 'Layout' }).click()
  await expect(probe.locator('section').first()).toContainText('Suite')
  await expect(probe.locator('.slide-brand')).toHaveCount(0)

  await page.keyboard.press('Escape')
  await editorFrame(page).locator('.cm-line', { hasText: '# Bilan' }).click()
  await editorFrame(page).getByRole('button', { name: 'Layout' }).click()
  await expect(probe.locator('section').first()).toContainText('Bilan')
  await expect(probe.locator('section:not(:has(.slide-brand))')).toHaveCount(0)
})

// A row whose place changes is a new row of the list: it draws its thumbnail too.
test('a slide that moves under the one before it keeps a thumbnail in the outline', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Solo\nsyntax:\n  split: heading\n---\n\n# Solo\n\n## Deux\n\nTexte.\n\n## Trois\n\nFin.\n')
  await editorFrame(page).getByRole('button', { name: 'Outline' }).click()
  await editorFrame(page).getByRole('button', { name: 'Show thumbnails' }).click()
  await expect(editorFrame(page).locator('[data-row="2.0"] .outline-thumbnail')).toContainText('Trois')

  await editorFrame(page).locator('.cm-line', { hasText: '## Trois' }).click()
  await page.keyboard.press('Home')
  await page.keyboard.type('#')
  await expect(editorFrame(page).locator('[data-row="1.1"] .outline-thumbnail')).toContainText('Trois')
})

test('the first slide written in an empty deck draws its thumbnail in the outline', async ({ page }) => {
  await openNewDeck(page, '---\ntitle: Vide\n---\n\n')
  await editorFrame(page).getByRole('button', { name: 'Outline' }).click()
  await editorFrame(page).getByRole('button', { name: 'Show thumbnails' }).click()
  await editorFrame(page).locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('# Premier')
  await expect(editorFrame(page).locator('[data-row="0.0"] .outline-thumbnail')).toContainText('Premier')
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

test('a file dropped outside the text leaves the page in place, and an image dropped on the slide is uploaded', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The drag of a file goes through the DevTools of Chromium.')
  await openEditor(page, '/edit/composants?solo')
  const image = fileURLToPath(new URL('../../public/images/placeholder.svg', import.meta.url))
  await expect(editorFrame(page).locator('.reveal')).toHaveClass(/\bready\b/)
  await page.evaluate(() => Object.assign(globalThis, { stayed: true }))
  let uploads = 0
  await page.route('**/api/media?*', (route) => {
    uploads++
    return route.fulfill({ json: { src: '/media/0123456789abcdef0123456789abcdef.svg' } })
  })
  const drags = await recordDrags(page)
  for (const zone of [page.getByRole('navigation').first(), editorFrame(page).getByRole('button', { name: 'Layout' }), editorFrame(page).getByRole('button', { name: 'Outline' })])
    await (await dragFile(page, zone, image)).drop()
  await expect.poll(async () => (await drags()).length).toBeGreaterThanOrEqual(3)
  expect(await drags()).not.toContain(false)
  expect([await page.evaluate(() => 'stayed' in globalThis), page.context().pages().length, uploads]).toEqual([true, 1, 0])

  await editorFrame(page).locator('.cm-line', { hasText: '### Citation' }).click()
  await (await dragFile(page, editorFrame(page).getByRole('group', { name: 'Slide' }), image)).drop()
  await expect(editorFrame(page).locator('.cm-content')).toContainText('::Image{src="/media/0123456789abcdef0123456789abcdef.svg"')
  expect(uploads).toBe(1)
})

test('an image dropped on the photo of a slide takes its place, though the text grew while it was uploaded', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The drag of a file goes through the DevTools of Chromium.')
  const slug = await createDeck(page, 'photo', '---\ntitle: Photo\n---\n\n# Bilan\n\n:layout{media="right" src="/images/placeholder.svg" alt="Une vue"}\n\nTexte\n')
  await gotoEditor(page, `/edit/${slug}?solo`)
  const kept = Promise.withResolvers<void>()
  await page.route('**/api/media?*', async (route) => {
    await kept.promise
    await route.fulfill({ json: { src: '/media/0123456789abcdef0123456789abcdef.svg' } })
  })
  const asked = page.waitForRequest('**/api/media?*')
  await (await dragFile(page, editorFrame(page).locator('.reveal .slide-media-pane'), fileURLToPath(new URL('../../public/images/placeholder.svg', import.meta.url)))).drop()
  await asked
  await editorFrame(page).locator('.cm-line', { hasText: '# Bilan' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' de juin')
  await expect(editorFrame(page).locator('.reveal section.present h1')).toHaveText('Bilan de juin')
  kept.resolve()
  await expect(editorFrame(page).locator('.cm-line', { hasText: ':layout' })).toHaveText(':layout{media="right" src="/media/0123456789abcdef0123456789abcdef.svg" alt="Une vue"}')
  await expect(editorFrame(page).locator('.cm-content')).not.toContainText('::Image')
})

test('an image dropped around the text of a slide takes the place of the photo behind it, and one dropped on the text joins the slide', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The drag of a file goes through the DevTools of Chromium.')
  const slug = await createDeck(page, 'fond', '---\ntitle: Fond\n---\n\n### Bilan\n\n:layout{media="behind" src="/images/placeholder.svg" alt="Une vue"}\n')
  await gotoEditor(page, `/edit/${slug}?solo`)
  await page.route('**/api/media?*', route => route.fulfill({ json: { src: '/media/0123456789abcdef0123456789abcdef.svg' } }))
  const image = fileURLToPath(new URL('../../public/images/placeholder.svg', import.meta.url))
  await expect(editorFrame(page).locator('.reveal')).toHaveClass(/\bready\b/)
  await (await dragFile(page, editorFrame(page).getByRole('group', { name: 'Slide' }), image)).drop()
  await expect(editorFrame(page).locator('.cm-line', { hasText: ':layout' })).toHaveText(':layout{media="behind" src="/media/0123456789abcdef0123456789abcdef.svg" alt="Une vue"}')
  await expect(editorFrame(page).locator('.cm-content')).not.toContainText('::Image')
  await expect(editorFrame(page).locator('.reveal section.present')).toHaveAttribute('data-background-image', /\/media\//)
  await (await dragFile(page, editorFrame(page).locator('.reveal section.present h3'), image)).drop()
  await expect(editorFrame(page).locator('.cm-content')).toContainText('::Image{src="/media/0123456789abcdef0123456789abcdef.svg"')
})

test('in the shared mode, an image that comes right after some words is undone without them', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The drag of a file goes through the DevTools of Chromium.')
  const slug = await createDeck(page, 'annuler', '---\ntitle: Annuler\n---\n\n### Bilan\n\nTexte\n')
  await gotoEditor(page, `/edit/${slug}`)
  await page.route('**/api/media?*', route => route.fulfill({ json: { src: '/media/0123456789abcdef0123456789abcdef.svg' } }))
  await expect(editorFrame(page).locator('.reveal')).toHaveClass(/\bready\b/)
  const image = await dragFile(page, editorFrame(page).getByRole('group', { name: 'Slide' }), fileURLToPath(new URL('../../public/images/placeholder.svg', import.meta.url)))
  const text = editorFrame(page).locator('.cm-line', { hasText: 'Texte' })
  await text.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' de juin')
  await image.drop()
  await expect(editorFrame(page).locator('.cm-content')).toContainText('::Image')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editorFrame(page).locator('.cm-content')).not.toContainText('::Image')
  await expect(text).toHaveText('Texte de juin')
})

test('the preview takes the size that the header gives to the slides while the person writes it', async ({ page }) => {
  const slug = await createDeck(page, 'taille', '---\ntitle: Taille\ntheme: dsfr\nreveal:\n  width: 1000\n---\n\n# Titre\n')
  await gotoEditor(page, `/edit/${slug}?solo`)
  const slides = editorFrame(page).locator('.reveal .slides')
  await expect(slides).toHaveCSS('width', '1000px')
  await editorFrame(page).locator('.cm-line', { hasText: 'width: 1000' }).click()
  await page.keyboard.press('End')
  for (let digit = 0; digit < 4; digit++)
    await page.keyboard.press('Backspace')
  // The size of the theme.
  await expect(slides).toHaveCSS('width', '1200px')
  await page.keyboard.insertText('80%')
  await expect(slides).not.toHaveCSS('width', '1200px')
  await expect(slides.getByText('Titre')).toBeInViewport()
  for (let character = 0; character < 3; character++)
    await page.keyboard.press('Backspace')
  await page.keyboard.type('0')
  await expect(editorFrame(page).locator('.cm-line', { hasText: 'width: 0' })).toBeVisible()
  await page.keyboard.press('Backspace')
  await page.keyboard.type('1280')
  await expect(slides).toHaveCSS('width', '1280px')
})
