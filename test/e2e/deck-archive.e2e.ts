import type { Locator, Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { readDeckArchive, writeDeckArchive } from '@vignettes/archive'
import { deckArchiveEntries, isArchiveProblem } from '@vignettes/core/deck'
import { textDigest } from '@vignettes/core/digest'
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

/** Clicks `button`, then reads the file the browser downloads: its name, and its archive when it is one. */
async function download(page: Page, button: Locator) {
  const downloading = page.waitForEvent('download')
  await button.click()
  const file = await downloading
  const bytes = new Uint8Array(await readFile((await file.path())!))
  if (!file.suggestedFilename().endsWith('.zip'))
    return { name: file.suggestedFilename(), archive: undefined }
  const archive = await readDeckArchive(bytes)
  if (isArchiveProblem(archive))
    throw new Error(archive.problem)
  return { name: file.suggestedFilename(), archive }
}

/** The draft and the published version the instance holds for a deck, as `vignettes push` reads them. */
function deckSource(page: Page, slug: string) {
  return page.evaluate(slug => fetch(`/api/presentations/${slug}?draft`).then(response => response.json()), slug) as Promise<{ content: string, publishedRaw: string | null }>
}

test('the draft of a deck with images downloads as its archive, which names the draft and the published version of the instance', async ({ page }) => {
  const file = await archive()
  const modal = await openArchive(page, file)
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await page.waitForURL(`${STUDIO}/edit/${file.slug}`)
  await page.getByRole('button', { name: 'Versions' }).click()
  const { name, archive: read } = await download(page, page.getByRole('button', { name: 'Download', exact: true }))
  expect(name).toBe(`${file.slug}-draft.zip`)
  expect(read!.slug).toBe(file.slug)
  expect(read!.text).toContain(`![One pixel](media/${file.name})`)
  expect(read!.entries.map(entry => entry.path)).toEqual([`media/${file.name}`])
  const source = await deckSource(page, file.slug)
  expect(read!.description.origin).toEqual({ instance: STUDIO, slug: file.slug, published: null, draft: await textDigest(source.content) })
})

/** Publishes the draft of a deck. */
async function publish(page: Page, slug: string) {
  expect(await page.evaluate(slug => fetch(`/api/presentations/${slug}/publish`, { method: 'POST' }).then(response => response.status), slug)).toBe(200)
}

test('the published version and an earlier version of the history download as archives that name the published version alone', async ({ page }) => {
  const file = await archive()
  const modal = await openArchive(page, file)
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await page.waitForURL(`${STUDIO}/edit/${file.slug}`)
  await publish(page, file.slug)
  // A change typed in the editor, saved to the draft, then published: version 2.
  await page.locator('.cm-line', { hasText: '# One image' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' again')
  await expect.poll(async () => (await deckSource(page, file.slug)).content).toContain('# One image again')
  await publish(page, file.slug)
  const published = await textDigest((await deckSource(page, file.slug)).publishedRaw!)
  const expected = { instance: STUDIO, slug: file.slug, published }

  await gotoHydrated(page, `${STUDIO}/projects/divers`)
  await page.getByRole('button', { name: `Actions for “Archive ${file.slug}”` }).click()
  const fromCatalog = await download(page, page.getByRole('menuitem', { name: 'Download the published version' }))
  expect(fromCatalog.name).toBe(`${file.slug}.zip`)
  expect(fromCatalog.archive!.description.origin).toEqual(expected)

  await gotoHydrated(page, `${STUDIO}/edit/${file.slug}`)
  await page.getByRole('button', { name: 'Versions' }).click()
  await page.getByText(/^Version 1\b/).first().click()
  const fromHistory = await download(page, page.getByRole('button', { name: 'Download', exact: true }))
  expect(fromHistory.name).toMatch(new RegExp(`^${file.slug}-version-\\d{4}-\\d{2}-\\d{2}\\.zip$`))
  expect(fromHistory.archive!.text).not.toContain('# One image again')
  expect(fromHistory.archive!.description.origin).toEqual(expected)
})

test('a deck none of whose images answers downloads as its .md file, and says so', async ({ page }) => {
  const file = await archive()
  const modal = await openArchive(page, file)
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await page.waitForURL(`${STUDIO}/edit/${file.slug}`)
  await page.route('**/media/*', route => route.abort())
  await page.getByRole('button', { name: 'Versions' }).click()
  const { name, archive: read } = await download(page, page.getByRole('button', { name: 'Download', exact: true }))
  expect(name).toBe(`${file.slug}-draft.md`)
  expect(read).toBeUndefined()
  await expect(page.getByLabel('Notifications (F8)').getByText('No image of the presentation could be downloaded')).toBeVisible()
})

test('a deck without images downloads as its .md file', async ({ page }) => {
  const slug = `texte-${randomBytes(3).toString('hex')}`
  await signInAsEditor(page)
  await gotoHydrated(page, `${STUDIO}/`)
  await page.getByRole('button', { name: 'New presentation' }).first().click()
  const modal = page.getByRole('dialog')
  await modal.getByText('Markdown file or archive').click()
  await modal.locator('input[type=file]').setInputFiles({ name: `${slug}.md`, mimeType: 'text/markdown', buffer: Buffer.from(`---\ntitle: Texte ${slug}\n---\n\n# Sans image\n`) })
  await modal.getByRole('textbox', { name: /address/i }).fill(slug)
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await page.waitForURL(`${STUDIO}/edit/${slug}`)
  await page.getByRole('button', { name: 'Versions' }).click()
  const { name, archive: read } = await download(page, page.getByRole('button', { name: 'Download', exact: true }))
  expect(name).toBe(`${slug}-draft.md`)
  expect(read).toBeUndefined()
})
