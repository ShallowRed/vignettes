import type { Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { expect, test } from '@playwright/test'
import { DECKS, signInAsEditor, STUDIO } from './fixtures/servers.ts'

// The Umami host of the second server of `playwright.config.ts`.
const UMAMI = 'https://stats.test'
const DECK_TITLE = 'Composants'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }

interface SentPageView {
  payload: { website: string, url: string, title: string, referrer: string }
}

async function collectPageViews<Sent = SentPageView>(page: Page): Promise<Sent[]> {
  const sent: Sent[] = []
  await page.route(`${UMAMI}/api/send`, (route) => {
    if (route.request().method() === 'POST')
      sent.push(route.request().postDataJSON())
    return route.fulfill({ status: 200, headers: CORS, json: {} })
  })
  return sent
}

function pushRoute(page: Page, path: string) {
  return page.evaluate((path) => {
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $router: { push: (to: string) => Promise<unknown> } } } } }).__vue_app__
    return app.config.globalProperties.$router.push(path).then(() => undefined)
  }, path)
}

test('a public deck sends one page view, without its query', async ({ page }) => {
  const sent = await collectPageViews(page)
  await page.goto(`${DECKS}/slides/composants?utm=secret#/1`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]!.payload).toMatchObject({ website: 'decks-website', url: '/slides/composants', title: DECK_TITLE })
  expect(JSON.stringify(sent[0])).not.toContain('secret')
})

test('a navigation in the page to a public deck sends its page view', async ({ page }) => {
  const sent = await collectPageViews(page)
  await page.goto(`${DECKS}/slides/composants`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await expect.poll(() => sent.length).toBe(1)
  await pushRoute(page, '/slides/cadres')
  await expect.poll(() => sent.map(view => view.payload.url)).toEqual(['/slides/composants', '/slides/cadres'])
})

test('a deck protected by a password sends no page view', async ({ page }) => {
  const sent = await collectPageViews(page)
  await page.goto(`${DECKS}/slides/composants`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await expect.poll(() => sent.length).toBe(1)
  const status = await page.evaluate(() => fetch('/api/presentations/protege/unlock', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'e2e-password' }),
  }).then(response => response.status))
  expect(status).toBe(200)
  await page.goto(`${DECKS}/slides/protege`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await page.waitForLoadState('networkidle')
  expect(sent).toHaveLength(1)
})

test('a page of the studio sends its template once', async ({ page }) => {
  const sent = await collectPageViews(page)
  await page.goto(`${STUDIO}/login`)
  await expect(page.locator('.tailwind-app')).toBeVisible()
  await expect.poll(() => sent.length).toBe(1)
  await page.waitForLoadState('networkidle')
  expect(sent).toHaveLength(1)
  expect(sent[0]!.payload).toMatchObject({ website: 'studio-website', url: '/login', title: '/login', referrer: '' })
})

test('the referrer of another site goes with the first page view alone', async ({ page }) => {
  const sent = await collectPageViews(page)
  await page.goto(`${STUDIO}/login`, { referer: 'https://other.test/article?id=secret' })
  await expect(page.locator('.tailwind-app')).toBeVisible()
  await expect.poll(() => sent.length).toBe(1)
  await pushRoute(page, '/confidentialite')
  await expect.poll(() => sent.map(view => view.payload.referrer)).toEqual(['https://other.test', ''])
})

test('a navigation inside a page sends no page view', async ({ page }) => {
  const sent = await collectPageViews(page)
  await page.goto(`${STUDIO}/login`)
  await expect(page.locator('.tailwind-app')).toBeVisible()
  await expect.poll(() => sent.length).toBe(1)
  await pushRoute(page, '/login#top')
  await pushRoute(page, '/confidentialite')
  await expect.poll(() => sent.map(view => view.payload.url)).toEqual(['/login', '/confidentialite'])
})

test('the privacy page states the retention period an instance sets', async ({ page }) => {
  await collectPageViews(page)
  await page.goto(`${STUDIO}/confidentialite`)
  await expect(page.getByText(/25 (mois|months)/)).toBeVisible()
  await expect(page.getByText(/\d+ (jours?|days?)/)).toHaveCount(0)
})

test('the privacy page states the traces of an instance that sends them', async ({ page }) => {
  await collectPageViews(page)
  await page.goto(`${STUDIO}/confidentialite`)
  await expect(page.getByText(/(modèle de la route|template of the route)/)).toBeVisible()
})

test('an error of a page reaches the error tracker without the query of the page', async ({ page }) => {
  await collectPageViews(page)
  const envelopes: string[] = []
  await page.route('https://errors.test/api/1/envelope/**', (route) => {
    envelopes.push(route.request().postData() ?? '')
    return route.fulfill({ status: 200, headers: CORS, json: {} })
  })
  await page.goto(`${DECKS}/slides/composants?ticket=secret`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('telemetry probe')
    })
  })
  await expect.poll(() => envelopes.find(envelope => envelope.includes('telemetry probe'))).toBeDefined()
  const envelope = envelopes.find(envelope => envelope.includes('telemetry probe'))!
  expect(envelope).not.toContain('secret')
  expect(envelope).not.toContain('"breadcrumbs":[{')
})

// The gestures of the editor, in solo: the draft of the fixture deck stays as it is.

interface SentEvent {
  type: string
  payload: { website: string, url: string, name?: string, data?: Record<string, string | boolean> }
}

async function openEditor(page: Page): Promise<SentEvent[]> {
  const sent = await collectPageViews<SentEvent>(page)
  await signInAsEditor(page)
  await page.goto(`${STUDIO}/edit/composants?solo`)
  await expect(page.getByText('Loading the editor…')).toHaveCount(0)
  return sent
}

async function expectEvent(sent: SentEvent[], name: string, data: Record<string, string | boolean>) {
  await expect.poll(() => sent.filter(event => event.payload.name)).toEqual([
    { type: 'event', payload: expect.objectContaining({ website: 'studio-website', url: '/edit/:slug', name, data }) },
  ])
}

test('a component inserted by the menu “Insert” sends its name', async ({ page }) => {
  const sent = await openEditor(page)
  await page.getByRole('button', { name: 'Insert' }).click()
  await page.getByRole('option', { name: /^Quote/ }).click()
  await expectEvent(sent, 'editor-inserted', { kind: 'component', name: 'Quote', via: 'toolbar' })
})

test('a slide inserted by the menu “Slide” sends its template', async ({ page }) => {
  const sent = await openEditor(page)
  await page.getByRole('button', { name: 'Slide', exact: true }).click()
  await page.getByRole('button', { name: 'Empty slide' }).click()
  await expectEvent(sent, 'editor-inserted', { kind: 'slide', template: 'empty', via: 'toolbar' })
})

test('a component inserted from the help sends its name', async ({ page }) => {
  const sent = await openEditor(page)
  await page.getByRole('button', { name: 'Help' }).click()
  await page.getByRole('button', { name: 'Insert Quote' }).click()
  await expect.poll(() => sent.filter(event => event.payload.name).map(event => [event.payload.name, event.payload.data])).toEqual([
    ['panel-opened', { panel: 'help' }],
    ['editor-inserted', { kind: 'component', name: 'Quote', via: 'help' }],
  ])
})

test('the image of the toolbar sends a placeholder image', async ({ page }) => {
  const sent = await openEditor(page)
  await page.getByRole('button', { name: 'Image from an address' }).click()
  await expectEvent(sent, 'editor-inserted', { kind: 'image', source: 'placeholder', via: 'toolbar' })
})

test('an image file chosen in the toolbar is uploaded, and sends a file image', async ({ page }) => {
  const sent = await openEditor(page)
  const uploaded = page.waitForResponse(response => response.url().includes('/api/media') && response.request().method() === 'POST')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Insert' }).click()
  await page.getByRole('option', { name: 'Upload an image' }).click()
  await (await chooser).setFiles({
    name: 'point.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'),
  })
  expect((await uploaded).ok()).toBe(true)
  await expectEvent(sent, 'editor-inserted', { kind: 'image', source: 'file', via: 'toolbar' })
})

test('a media placed by the panel “Layout” sends its placement', async ({ page }) => {
  const sent = await openEditor(page)
  await page.locator('.cm-line', { hasText: '### Citation' }).click()
  await page.getByRole('button', { name: 'Layout' }).click()
  await page.getByRole('dialog', { name: 'Layout' }).getByRole('button', { name: 'Right' }).click()
  await expectEvent(sent, 'layout-applied', { via: 'placement' })
})

for (const [panel, open] of [
  ['help', (page: Page) => page.getByRole('button', { name: 'Help' }).click()],
  ['symbols', (page: Page) => page.getByRole('button', { name: 'Icons' }).click()],
  ['outline', (page: Page) => page.getByRole('button', { name: 'Outline' }).click()],
  ['history', (page: Page) => page.getByRole('button', { name: 'Versions' }).click()],
  ['meta', (page: Page) => page.getByRole('button', { name: 'Settings' }).click()],
] as const) {
  test(`the ${panel} panel sends its opening`, async ({ page }) => {
    const sent = await openEditor(page)
    await open(page)
    await expectEvent(sent, 'panel-opened', { panel })
  })
}
