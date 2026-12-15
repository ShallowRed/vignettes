import type { BrowserContext, Page } from '@playwright/test'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }

interface PageView { address: string, website: string, url: string }

/** Keeps the page views of the site, those of one page or of a whole browser, away from the Umami service the build names, and lists them. */
export async function interceptPageViews(pages: Page | BrowserContext): Promise<PageView[]> {
  const sent: PageView[] = []
  await pages.route('**/api/send', (route) => {
    const request = route.request()
    if (request.method() === 'POST')
      sent.push({ address: request.url(), website: request.postDataJSON().payload.website, url: request.postDataJSON().payload.url })
    return route.fulfill({ status: 200, headers: CORS, json: {} })
  })
  return sent
}

/** The Umami service the build names, empty on a build without one. */
export function umamiOfBuild(page: Page): Promise<{ host: string, websiteId: string }> {
  return page.evaluate(() => {
    const root = document.querySelector('#__nuxt') as unknown as { __vue_app__: { $nuxt: { $config: { public: { umami: { host: string, websiteId: string } } } } } }
    const { host, websiteId } = root.__vue_app__.$nuxt.$config.public.umami
    return { host, websiteId }
  })
}
