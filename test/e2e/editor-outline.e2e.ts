import { expect } from '@playwright/test'
import { openNewDeck, test } from './fixtures/editor.ts'
import { editorFrame } from './fixtures/servers.ts'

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
