import type { Page } from '@playwright/test'

/**
 * Holds the writes on `path` until `release` is called, then sends them to the
 * server, or gives them `answer`; `sent` resolves on the first one. Reads go to
 * the server: a navigation reads the catalog again when its list is over two
 * seconds old.
 */
export async function hold(page: Page, path: string | RegExp, answer?: { status: number, json: object }) {
  let release!: () => void
  const released = new Promise<void>(resolve => release = resolve)
  let arrive!: () => void
  const sent = new Promise<void>(resolve => arrive = resolve)
  await page.route(url => typeof path === 'string' ? url.pathname === path : path.test(url.pathname), async (route) => {
    if (route.request().method() === 'GET')
      return await route.fallback()
    arrive()
    await released
    await (answer ? route.fulfill(answer) : route.fallback())
  })
  return { sent, release }
}
