import type { Page } from '@playwright/test'

// The host the fixture deck `cadres` frames, which exists only in the tests that
// intercept its pages.
const FRAMES = 'https://frames.test'

/** The page framed on the sixth slide of `cadres`. */
export const FRAMED_PAGE = `${FRAMES}/page-integree.html`

/** The page framed on the seventh slide of `cadres`, which focuses its own field. */
export const FOCUSING_PAGE = `${FRAMES}/page-focus.html`

/** Answers the address of the framed page, and counts its loads. */
export async function serveFramedPage(page: Page) {
  const served = { count: 0 }
  await page.route(FRAMED_PAGE, (route) => {
    served.count++
    return route.fulfill({ contentType: 'text/html', body: '<p>Page intégrée</p>' })
  })
  return served
}
