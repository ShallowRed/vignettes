import type { Page } from '@playwright/test'

/** The page framed on the sixth slide of the fixture deck `cadres`. */
export const FRAMED_PAGE = 'http://127.0.0.1:3210/page-integree.html'

/** Answers the address of the framed page, and counts its loads. */
export async function serveFramedPage(page: Page) {
  const served = { count: 0 }
  await page.route(FRAMED_PAGE, (route) => {
    served.count++
    return route.fulfill({ contentType: 'text/html', body: '<p>Page intégrée</p>' })
  })
  return served
}
