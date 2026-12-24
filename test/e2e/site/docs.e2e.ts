import { readFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { gotoHydrated } from '../fixtures/hydration.ts'
import { slideStyles } from '../fixtures/slide-styles.ts'
import { interceptPageViews, umamiOfBuild } from '../fixtures/umami.ts'

// The generated pages of the documentation, on which Nuxt Security writes
// nothing: they load, search and draw their decks without a console error.

const PAGES = [
  { path: '/fr', decks: true, search: 'Rechercher', query: 'tableau', dark: 'Passer en mode sombre' },
  { path: '/fr/docs/writing/components', decks: true, search: 'Rechercher', query: 'tableau', dark: 'Passer en mode sombre' },
  { path: '/en/docs/privacy', decks: false, search: 'Search', query: 'theme', dark: 'Switch to dark mode' },
]

for (const { path, decks, search, query, dark } of PAGES) {
  test(`${path} searches, changes its color mode${decks ? ' and draws its decks' : ''} without a console error`, async ({ page }) => {
    const errors: string[] = []
    page.on('console', message => message.type() === 'error' && errors.push(message.text()))
    page.on('pageerror', error => errors.push(error.message))
    await interceptPageViews(page)
    await gotoHydrated(page, path)

    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(0)
    await expect(page.locator('[integrity]')).toHaveCount(0)

    if (decks)
      await expect(page.locator('.reveal.ready').first()).toContainText(/\S/)

    await page.getByRole('banner').getByRole('button', { name: dark }).click()
    await expect(page.locator('html')).toHaveClass(/\bdark\b/)

    await page.getByRole('banner').getByRole('button', { name: search }).click()
    await page.getByRole('dialog').getByRole('textbox').fill(query)
    await expect(page.getByRole('option').filter({ has: page.locator('mark') }).first()).toBeVisible()

    expect(errors).toEqual([])
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`in ${colorScheme} mode`, () => {
    test.use({ colorScheme })

    test('a deck of a documentation page takes the computed styles of the deck page', async ({ page }) => {
      const fixture = readFileSync(fileURLToPath(new URL('../fixtures/decks/styles-du-deck.md', import.meta.url)), 'utf8')
      await interceptPageViews(page)
      // The page shows the fixture deck in place of its first example, whose text its payload holds.
      await page.route('**/fr/docs/writing/components/_payload.json*', async (route) => {
        const response = await route.fetch()
        const payload = (await response.json() as unknown[]).map(value => typeof value === 'string' && value.startsWith('### ') && value.includes('::Quote{') ? fixture : value)
        await route.fulfill({ response, json: payload })
      })
      await page.goto('/fr/docs/writing/components')
      await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${colorScheme}\\b`))
      const deck = page.locator('.reveal').first()
      const slide = deck.locator('.slides section.present')
      // The deck draws its first slide again when its page has parsed it, and drops an earlier move.
      await expect(async () => {
        if (await slide.locator('h1').count())
          await deck.locator('.controls .navigate-right').click()
        await expect(slide.locator('table')).toBeVisible({ timeout: 500 })
      }).toPass()
      // The arrow takes another color under the pointer.
      await page.mouse.move(0, 0)
      expect(await slideStyles(deck)).toMatchSnapshot('deck-styles.json')
    })
  })
}

test('a page sends its page view to the Umami service of the build, and none to a build without one', async ({ page }) => {
  const sent = await interceptPageViews(page)
  await page.goto('/en/docs/privacy')
  await expect(page.getByRole('banner').getByRole('button', { name: 'Switch to dark mode' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const { host, websiteId } = await umamiOfBuild(page)
  if (process.env.GITHUB_EVENT_NAME === 'pull_request')
    expect({ host, websiteId }).toEqual({ host: 'https://stats.test', websiteId: 'e2e-site' })
  expect(sent.map(({ address, payload }) => [address, payload.website, payload.url])).toEqual(host && websiteId
    ? [[`${host.replace(/\/$/, '')}/api/send`, websiteId, '/en/docs/privacy']]
    : [])
})

test('the build compresses a page, its script and its stylesheet', async ({ request }) => {
  const html = await (await request.get('/fr')).text()
  const [, script] = html.match(/<script type="module" src="([^"]+)"/)!
  const [, stylesheet] = html.match(/<link rel="stylesheet" href="([^"]+)"/)!
  for (const address of ['/fr', script!, stylesheet!])
    expect((await request.get(address)).headers()['content-encoding'], address).toBe('br')
})
