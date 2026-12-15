import type { Page } from '@playwright/test'
import process from 'node:process'
import { expect, test } from '@playwright/test'

// The generated pages of the documentation, on which Nuxt Security writes
// nothing: they load, search and draw their decks without a console error.

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }

interface PageView { address: string, website: string, url: string }

/** Keeps the page views of the site away from the Umami service the build names, and lists them. */
async function interceptPageViews(page: Page): Promise<PageView[]> {
  const sent: PageView[] = []
  await page.route('**/api/send', (route) => {
    const request = route.request()
    if (request.method() === 'POST')
      sent.push({ address: request.url(), website: request.postDataJSON().payload.website, url: request.postDataJSON().payload.url })
    return route.fulfill({ status: 200, headers: CORS, json: {} })
  })
  return sent
}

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
    await page.goto(path)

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

test('a page sends its page view to the Umami service of the build, and none to a build without one', async ({ page }) => {
  const sent = await interceptPageViews(page)
  await page.goto('/en/docs/privacy')
  await expect(page.getByRole('banner').getByRole('button', { name: 'Switch to dark mode' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const { host, websiteId } = await page.evaluate(() => {
    const root = document.querySelector('#__nuxt') as unknown as { __vue_app__: { $nuxt: { $config: { public: { umami: { host: string, websiteId: string } } } } } }
    const { host, websiteId } = root.__vue_app__.$nuxt.$config.public.umami
    return { host, websiteId }
  })
  if (process.env.GITHUB_EVENT_NAME === 'pull_request')
    expect({ host, websiteId }).toEqual({ host: 'https://stats.test', websiteId: 'e2e-site' })
  expect(sent).toEqual(host && websiteId
    ? [{ address: `${host.replace(/\/$/, '')}/api/send`, website: websiteId, url: '/en/docs/privacy' }]
    : [])
})
