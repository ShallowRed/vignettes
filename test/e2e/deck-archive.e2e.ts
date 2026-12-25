import type { Locator, Page, Request, Route } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { readDeckArchive, writeDeckArchive } from '@vignettes/archive'
import { deckArchiveEntries, isArchiveProblem } from '@vignettes/core/deck'
import { textDigest } from '@vignettes/core/digest'
import { mediaName } from '@vignettes/core/media'
import { gotoHydrated } from './fixtures/hydration.ts'
import { PIXEL } from './fixtures/pixel.ts'
import { signInAsEditor, STUDIO } from './fixtures/servers.ts'
import { interceptPageViews } from './fixtures/umami.ts'

/** The archive of a deck of one image, under a slug of its own: a test imports several, and a retry holds those of the earlier attempt. */
async function archive({ frontmatter = true, citedTwice = false } = {}) {
  const slug = `archive-${randomBytes(3).toString('hex')}`
  const name = await mediaName(PIXEL, 'image/png')
  const raw = `${frontmatter ? `---\ntitle: Archive ${slug}\n---\n\n` : ''}# One image\n\n![One pixel](/media/${name})\n${citedTwice ? `\n![The same pixel](./media/${name})\n` : ''}`
  return { slug, name, buffer: Buffer.from(writeDeckArchive(deckArchiveEntries({ slug, raw, images: [{ name, data: PIXEL }] }))) }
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
  await expect(image).toHaveJSProperty('naturalWidth', 1)
})

test('an archive whose deck has no title keeps its slug as the address when a title is typed', async ({ page }) => {
  const file = await archive({ frontmatter: false })
  const modal = await openArchive(page, file)
  await modal.getByRole('textbox', { name: 'Title' }).fill('Typed title')
  await expect(modal.getByRole('textbox', { name: /address/i })).toHaveValue(file.slug)
  await expect(modal.getByText(`Name of the .md file of the archive: /slides/${file.slug}`)).toBeVisible()
})

for (const [failure, answer, reason] of [
  ['refuses', (route: Route) => route.fulfill({ status: 503, json: { statusCode: 503, statusMessage: 'Unavailable', data: { reason: 'storage' } } }), 'The image storage is unavailable.'],
  ['stores under another name', (route: Route) => route.fulfill({ status: 200, json: { src: '/media/0000000000000000.png' } }), 'The studio stored the image under another name: open the presentation and add the image from the editor.'],
  ['leaves without an answer', (route: Route) => route.abort(), 'The studio did not answer.'],
] as const) {
  test(`an image the instance ${failure} keeps the window open, and sending it again opens the deck`, async ({ page }) => {
    const file = await archive()
    const modal = await openArchive(page, file)
    await page.route('**/api/media?*', answer)
    await modal.getByRole('button', { name: 'Create and edit' }).click()
    await expect(modal.getByRole('alert')).toContainText('An image was not sent.')
    const image = modal.getByRole('listitem')
    await expect(image).toContainText('Slide 1')
    await expect(image).toContainText(reason)
    await expect(image).not.toContainText(file.name)
    await expect.poll(() => image.locator('img').evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1)
    // A second failure shows its alert again, which a screen reader announces.
    const alert = await modal.getByRole('alert').elementHandle()
    await page.route('**/api/media?*', route => route.fulfill({ status: 403, json: { statusCode: 403, statusMessage: 'Forbidden' } }))
    const again = modal.getByRole('button', { name: 'Send the image again' })
    await again.focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => alert!.evaluate(element => element.isConnected)).toBe(false)
    await expect(modal.getByRole('alert')).toContainText('An image was not sent.')
    await expect(image).toContainText('Forbidden')
    await expect(image).not.toContainText(reason)
    await expect(again).toBeFocused()
    await page.unroute('**/api/media?*')
    await modal.getByRole('button', { name: 'Send the image again' }).click()
    await page.waitForURL(`${STUDIO}/edit/${file.slug}`)
    await expect(page.locator(`.reveal img[src="/media/${file.name}"]`).first()).toBeVisible()
  })
}

test('an image that the text of an archive cites by two paths is sent once', async ({ page }) => {
  const file = await archive({ citedTwice: true })
  const modal = await openArchive(page, file)
  const media: string[] = []
  page.on('request', request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/media' && media.push(request.url()))
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await page.waitForURL(`${STUDIO}/edit/${file.slug}`)
  await expect(page.locator(`.reveal img[src="/media/${file.name}"]`)).toHaveCount(2)
  expect(media).toHaveLength(1)
})

test('a deck created from a template after an archive was chosen sends none of the images of the archive, and counts as a template', async ({ page }) => {
  const sent = await interceptPageViews(page)
  const modal = await openArchive(page, await archive())
  const media: string[] = []
  page.on('request', request => request.url().includes('/api/media') && media.push(request.url()))
  await modal.getByText('Blank presentation').click()
  await modal.getByRole('textbox', { name: 'Title' }).fill('From a template')
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await page.waitForURL(/\/edit\//)
  expect(media).toEqual([])
  await expect.poll(() => sent.filter(event => event.payload.name === 'deck-created').map(event => event.payload.data)).toEqual([{ source: 'template' }])
})

/** Holds the POST requests to the path `path` until `release` is called; `sent` resolves on the first one. */
async function hold(page: Page, path: string) {
  let release!: () => void
  const released = new Promise<void>(resolve => release = resolve)
  const held = (request: Request) => request.method() === 'POST' && new URL(request.url()).pathname === path
  const sent = page.waitForRequest(held)
  await page.route(url => url.pathname === path, async (route) => {
    if (held(route.request()))
      await released
    await route.fallback()
  })
  return { sent, release }
}

for (const [moment, path] of [['the deck is created', '/api/presentations'], ['the images are sent', '/api/media']] as const) {
  test(`closing the window while ${moment} leaves the person on their page`, async ({ page }) => {
    const modal = await openArchive(page, await archive())
    const held = await hold(page, path)
    await modal.getByRole('button', { name: 'Create and edit' }).click()
    await held.sent
    await modal.getByRole('button', { name: 'Cancel' }).click()
    held.release()
    await expect(page.getByText('Presentation created', { exact: true })).toBeVisible()
    // The editor would open right after this notice: the page has two seconds to leave.
    expect(await page.waitForURL(/\/edit\//, { timeout: 2_000 }).then(() => 'editor', () => 'home')).toBe('home')
  })
}

test('a window closed while the images are sent leaves a notice of those the instance refuses, which opens the deck', async ({ page }) => {
  const file = await archive()
  const modal = await openArchive(page, file)
  await page.route('**/api/media?*', route => route.fulfill({ status: 413, json: { statusCode: 413, statusMessage: 'Too large' } }))
  const held = await hold(page, '/api/media')
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await held.sent
  await modal.getByRole('button', { name: 'Cancel' }).click()
  held.release()
  const notice = page.getByLabel(/^Notifications/).getByRole('listitem').filter({ hasText: 'An image was not sent.' })
  await expect(notice).toContainText(`The presentation “Archive ${file.slug}” is created.`)
  await notice.getByRole('link', { name: 'Open the presentation' }).click()
  await page.waitForURL(`${STUDIO}/edit/${file.slug}`)
  await expect(notice).toHaveCount(0)
})

test('a window closed and opened again while the deck is created sends the images of the archive the deck came from', async ({ page }) => {
  const sent = await interceptPageViews(page)
  const file = await archive()
  const modal = await openArchive(page, file)
  const held = await hold(page, '/api/presentations')
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await held.sent
  await modal.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'New presentation' }).first().click()
  const media = page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/media')
  held.release()
  expect(new URL((await media).url()).searchParams.get('deck')).toBe(file.slug)
  await expect.poll(() => sent.filter(event => event.payload.name === 'deck-created').map(event => event.payload.data)).toEqual([{ source: 'archive' }])
  // The editor would open right after the notice: the page has two seconds to leave.
  expect(await page.waitForURL(/\/edit\//, { timeout: 2_000 }).then(() => 'editor', () => 'home')).toBe('home')
  await expect(page.getByRole('dialog', { name: 'New presentation' })).toBeVisible()
})

test('a new edition closed while the copy is created leaves the person on their page, and names the edition when a variant window opens meanwhile', async ({ page }) => {
  const file = await archive()
  const modal = await openArchive(page, file)
  await modal.getByRole('button', { name: 'Create and edit' }).click()
  await page.waitForURL(`${STUDIO}/edit/${file.slug}`)
  await gotoHydrated(page, `${STUDIO}/projects/divers`)
  await page.getByRole('button', { name: `Actions for “Archive ${file.slug}”` }).click()
  await page.getByRole('menuitem', { name: 'New edition…' }).click()
  const copy = page.getByRole('dialog')
  const held = await hold(page, `/api/presentations/${file.slug}/duplicate`)
  await copy.getByRole('button', { name: 'Create the edition' }).click()
  await held.sent
  await copy.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: `Actions for “Archive ${file.slug}”` }).click()
  await page.getByRole('menuitem', { name: 'Create a variant…' }).click()
  held.release()
  await expect(page.getByText('New edition created', { exact: true })).toBeVisible()
  // The editor would open right after this notice: the page has two seconds to leave.
  expect(await page.waitForURL(/\/edit\//, { timeout: 2_000 }).then(() => 'editor', () => 'folder')).toBe('folder')
  await expect(page.getByRole('dialog', { name: 'Create a variant' })).toBeVisible()
  await expect(page.getByText('Variant created', { exact: true })).toHaveCount(0)
})

test('an archive the studio refuses names its reason and blocks the creation', async ({ page }) => {
  const modal = await openArchive(page, await archive())
  await modal.locator('input[type=file]').setInputFiles({ name: 'text.zip', mimeType: 'application/zip', buffer: Buffer.from('# Not an archive\n') })
  await expect(modal.getByText('This file is not a readable .zip archive')).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Create and edit' })).toBeDisabled()
})

/** Clicks `button`, then reads the file the browser downloads: its name, its bytes, and its archive when it is one. */
async function download(page: Page, button: Locator) {
  const downloading = page.waitForEvent('download')
  await button.click()
  const file = await downloading
  const bytes = new Uint8Array(await readFile((await file.path())!))
  if (!file.suggestedFilename().endsWith('.zip'))
    return { name: file.suggestedFilename(), bytes, archive: undefined }
  const archive = await readDeckArchive(bytes)
  if (isArchiveProblem(archive))
    throw new Error(archive.problem)
  return { name: file.suggestedFilename(), bytes, archive }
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
  const { name, bytes, archive: read } = await download(page, page.getByRole('button', { name: 'Download', exact: true }))
  expect(name).toBe(`${file.slug}-draft.zip`)
  expect(read!.slug).toBe(file.slug)
  expect(read!.text).toContain(`![One pixel](media/${file.name})`)
  expect(read!.entries.map(entry => entry.path)).toEqual([`media/${file.name}`])
  const source = await deckSource(page, file.slug)
  expect(read!.description.origin).toEqual({ instance: STUDIO, slug: file.slug, published: null, draft: await textDigest(source.content) })

  // The menu of the deck in the catalog gives the same file.
  await gotoHydrated(page, `${STUDIO}/projects/divers`)
  await page.getByRole('button', { name: `Actions for “Archive ${file.slug}”` }).click()
  const fromCatalog = await download(page, page.getByRole('menuitem', { name: 'Download the draft' }))
  expect(fromCatalog.name).toBe(name)
  expect(Buffer.from(fromCatalog.bytes).equals(bytes)).toBe(true)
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
