import type { BrowserContext, Page } from '@playwright/test'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }

/** A request to the sending API: a page view, or an event when it has a name. */
interface Sent { address: string, body: string, payload: { website: string, url: string, title: string, referrer: string, name?: string, data?: Record<string, string> } }

/** Keeps the page views and the events of the site, those of one page or of a whole browser, away from the Umami service the build names, and lists them. */
export async function interceptPageViews(pages: Page | BrowserContext): Promise<Sent[]> {
  const sent: Sent[] = []
  await pages.route('**/api/send', (route) => {
    const request = route.request()
    if (request.method() === 'POST')
      sent.push({ address: request.url(), body: request.postData()!, payload: request.postDataJSON().payload })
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
