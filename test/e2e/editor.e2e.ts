import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { FRAMED_PAGE, serveFramedPage } from './fixtures/framed-page.ts'
import { signInAsEditor, STUDIO } from './fixtures/servers.ts'

// The preview of the editor, which draws a slide again once its text changes.

test('a frame of the slide on screen loads again once the text of the slide changes', async ({ page }) => {
  await serveFramedPage(page)
  await signInAsEditor(page)
  await page.goto(`${STUDIO}/edit/cadres`)

  // The caret in the slide opens it in the preview, and Reveal loads its frame.
  await page.locator('.cm-line', { hasText: '## Page intégrée' }).click()
  const slide = page.locator('.reveal .slides section.present')
  await expect(slide.locator('iframe')).toHaveAttribute('src', FRAMED_PAGE)

  // A server kept between two runs, or a retry, holds the title of the earlier run.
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

  const heading = page.locator('.cm-line', { hasText: '## Page intégrée' })
  await heading.click()
  const slide = page.locator('.reveal .slides section.present')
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
  await page.locator('.cm-line', { hasText: '## Quatre' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(` ${mark}`)
  await expect(page.locator('.reveal .slides section', { hasText: `Quatre ${mark}` })).toBeHidden()
  await expect(slide.locator('h2')).toContainText('Page intégrée')
})

test('the list of problems places on its line an alias of a YAML head, which the render refuses', async ({ page }) => {
  await signInAsEditor(page)
  await page.goto(`${STUDIO}/edit/cadres`)
  const end = page.locator('.cm-line', { hasText: '## Fin' })
  await end.click()
  await page.keyboard.press('End')
  for (const line of ['', '::Columns', '---', 'first: &a Ventes', 'other: *a', '---', 'Texte', '::']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(line)
    // Closes the list of suggestions, which would take the Enter key.
    await page.keyboard.press('Escape')
  }

  const lines = await page.locator('.cm-line').allTextContents()
  const alias = lines.indexOf('other: *a') + 1
  const issues = page.getByRole('list', { name: 'Problems in the text' })
  await expect(issues).toContainText('The preview shows the last readable version')
  await expect(issues.getByRole('button', { name: `Line ${alias}: attributes of “Columns” to fix` })).toBeVisible()

  // The deck the other cases open stays readable.
  for (let row = 0; row < 8; row++)
    await page.keyboard.press('Shift+ArrowUp')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Backspace')
  await expect(page.getByText('The preview shows the last readable version')).toBeHidden()
})
