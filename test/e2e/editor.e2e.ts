import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { expect } from '@playwright/test'
import { openNewDeck, test } from './fixtures/editor.ts'
import { dragFile, recordDrags } from './fixtures/file-drag.ts'
import { FRAMED_PAGE, serveFramedPage } from './fixtures/framed-page.ts'
import { createDeck, DECKS, editorFrame, gotoEditor, openEditor, signInAsEditor, STUDIO } from './fixtures/servers.ts'

test('the page writes a key of the editor that its locale lacks', async ({ page, missingMessages }) => {
  await openEditor(page, '/edit/composants?solo')
  await page.evaluate(() => {
    const app = (document.querySelector('#__nuxt') as { __vue_app__?: { config: { globalProperties: { $t: (key: string) => string } } } } | null)!.__vue_app__!
    app.config.globalProperties.$t('editor.zz-missing')
  })
  await expect.poll(() => missingMessages).toEqual(['[i18n] missing en editor.zz-missing'])
  missingMessages.length = 0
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
