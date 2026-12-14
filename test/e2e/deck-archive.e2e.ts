import type { Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { writeDeckArchive } from '@vignettes/archive'
import { deckArchiveEntries } from '@vignettes/core/deck'
import { mediaName } from '@vignettes/core/media'
import { gotoHydrated } from './fixtures/hydration.ts'
import { signInAsEditor, STUDIO } from './fixtures/servers.ts'

// A PNG of one pixel.
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))

/** The archive of a deck of one image, under a slug of its own: a server kept between two runs holds the decks of the earlier run. */
async function archive(frontmatter = true) {
  const slug = `archive-${randomBytes(3).toString('hex')}`
  const name = await mediaName(PNG, 'image/png')
  const raw = `${frontmatter ? `---\ntitle: Archive ${slug}\n---\n\n` : ''}# One image\n\n![One pixel](/media/${name})\n`
  return { slug, name, buffer: Buffer.from(writeDeckArchive(deckArchiveEntries({ slug, raw, images: [{ name, data: PNG }] }))) }
}

async function openArchive(page: Page, file: { slug: string, buffer: Buffer }) {
  await signInAsEditor(page)
  await gotoHydrated(page, `${STUDIO}/`)
  await page.getByRole('button', { name: 'New presentation' }).first().click()
  const modal = page.getByRole('dialog')
  await modal.getByText('Markdown file or archive').click()
  await modal.locator('input[type=file]').setInputFiles({ name: `${file.slug}.zip`, mimeType: 'application/zip', buffer: file.buffer })
  await expect(modal.getByRole('textbox', { name: /address/i })).toHaveValue(file.slug)
  return modal
}

test('an archive opened in the creation window creates its deck, whose image shows', async ({ page }) => {
  const file = await archive()
  const modal = await openArchive(page, file)
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await page.waitForURL(`${STUDIO}/edit/${file.slug}`)
  const image = page.locator(`.reveal img[src="/media/${file.name}"]`).first()
  await expect(image).toBeVisible()
  expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1)
})

test('an archive whose deck has no title keeps its slug as the address when a title is typed', async ({ page }) => {
  const file = await archive(false)
  const modal = await openArchive(page, file)
  await modal.getByRole('textbox', { name: 'Title' }).fill('Typed title')
  await expect(modal.getByRole('textbox', { name: /address/i })).toHaveValue(file.slug)
})

test('an image the instance refuses keeps the window open, and sending it again opens the deck', async ({ page }) => {
  const file = await archive()
  const modal = await openArchive(page, file)
  await page.route('**/api/media?*', route => route.fulfill({ status: 503, json: { statusCode: 503, statusMessage: 'Unavailable' } }))
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await expect(modal.getByText('The presentation is created, but an image was not sent.')).toBeVisible()
  await expect(modal.getByText(`media/${file.name}`)).toBeVisible()
  await page.unroute('**/api/media?*')
  await modal.getByRole('button', { name: 'Send the images again' }).click()
  await page.waitForURL(`${STUDIO}/edit/${file.slug}`)
  await expect(page.locator(`.reveal img[src="/media/${file.name}"]`).first()).toBeVisible()
})

test('an archive the studio refuses names its reason and blocks the creation', async ({ page }) => {
  const modal = await openArchive(page, await archive())
  await modal.locator('input[type=file]').setInputFiles({ name: 'text.zip', mimeType: 'application/zip', buffer: Buffer.from('# Not an archive\n') })
  await expect(modal.getByText('This file is not a readable .zip archive')).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Create and edit' })).toBeDisabled()
})
