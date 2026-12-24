import type { APIRequestContext, Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
import { DECKS, SERVERS, STUDIO } from './fixtures/servers.ts'

const DECK = '/slides/composants'

// A request from Node reaches the loopback by its address and names the host in
// a header: the resolver of the system may not know `*.localhost`.
function send(request: APIRequestContext, method: 'GET' | 'POST', host: string, path: string) {
  return request.fetch(`${SERVERS.origins.loopback}${path}`, { method, headers: { host }, maxRedirects: 0 })
}

test('a deck page opened on the studio loads on the deck origin', async ({ page }) => {
  await page.goto(`${STUDIO}${DECK}`)
  await expect(page).toHaveURL(`${DECKS}${DECK}`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
})

test('the sign-in command of a deck opens the login page of the studio', async ({ page }) => {
  await page.goto(`${DECKS}${DECK}`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  const login = await page.locator('.deck-control[href^="/login"]').getAttribute('href')
  await page.goto(`${DECKS}${login}`)
  // The redirect is read decoded: the server of the trials encodes it otherwise.
  await expect(page).toHaveURL(url => url.origin === STUDIO && url.pathname === '/login' && url.searchParams.get('redirect') === `${DECK}#/0/0`)
  await expect(page.locator('.tailwind-app')).toBeVisible()
})

test('a link of the studio to a deck page leaves for the deck origin', async ({ page }) => {
  await page.goto(`${STUDIO}/login`)
  await expect(page.locator('.tailwind-app')).toBeVisible()
  // The server renders the page before the application mounts on it.
  await page.waitForFunction(() => '__vue_app__' in document.querySelector('#__nuxt')!)
  // No page of the studio links to a deck for a visitor without a session: the
  // test pushes the route through the router of the page.
  await page.evaluate((path) => {
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $router: { push: (to: string) => unknown } } } } }).__vue_app__
    return app.config.globalProperties.$router.push(path)
  }, DECK)
  await expect(page).toHaveURL(`${DECKS}${DECK}`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
})

test('the deck origin sends a read of the studio to the studio and refuses a write', async ({ request }) => {
  const read = await send(request, 'GET', SERVERS.origins.decksHost, '/')
  expect(read.status()).toBe(302)
  expect(read.headers().location).toBe(`${STUDIO}/`)
  expect((await send(request, 'POST', SERVERS.origins.decksHost, '/api/presentations')).status()).toBe(404)
})

test('another address sends a read to the studio and refuses a write', async ({ request }) => {
  const read = await send(request, 'GET', `other.localhost:${SERVERS.origins.port}`, DECK)
  expect(read.status()).toBe(302)
  expect(read.headers().location).toBe(`${STUDIO}${DECK}`)
  expect((await send(request, 'POST', `other.localhost:${SERVERS.origins.port}`, '/api/presentations')).status()).toBe(404)
})

test('the deck origin sets no session cookie of the studio', async ({ page }) => {
  await page.goto(`${DECKS}${DECK}`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await page.evaluate(() => fetch('/api/_auth/session'))
  const names = (await page.context().cookies(DECKS)).map(cookie => cookie.name)
  expect(names).not.toContain('nuxt-session')
})

/** Exports the deck at `path` with the PowerPoint command, and gives the name and the parts of the file. */
async function exportPowerPoint(page: Page, path: string) {
  await page.goto(`${DECKS}${path}`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.locator('.deck-veil')).toBeHidden()

  await page.locator('.deck-controls').hover()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exporter en PowerPoint' }).click()
  const file = await download
  return { name: file.suggestedFilename(), zip: await JSZip.loadAsync(await readFile((await file.path())!)) }
}

test('the PowerPoint command, on trial, downloads a file with a slide per slide of the deck', async ({ page }) => {
  const { name, zip } = await exportPowerPoint(page, DECK)
  const slides = await page.locator('.reveal .slides section:not(.stack)').count()

  expect(name).toBe('composants.pptx')
  expect(Object.keys(zip.files).filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path))).toHaveLength(slides)
  expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('<a:t>Composants</a:t>')
})

test('a photo beside the text fills its side of the PowerPoint slide and stays inside it', async ({ page }) => {
  const { zip } = await exportPowerPoint(page, '/slides/photos')
  const numbers = async (path: string, pattern: RegExp) => (await zip.file(path)!.async('string')).match(pattern)!.slice(1).map(Number)
  const [width, height] = await numbers('ppt/presentation.xml', /<p:sldSz cx="(\d+)" cy="(\d+)"/) as [number, number]
  const [x, y, w, h] = await numbers('ppt/slides/slide2.xml', /<p:pic>.*?<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/s) as [number, number, number, number]
  // In thousandths of the slide, as the export rounds its measures.
  expect([(x + w) / width, y / height, h / height].map(share => Math.round(share * 1000))).toEqual([1000, 0, 1000])
})
