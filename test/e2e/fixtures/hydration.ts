import type { Page } from '@playwright/test'

/** Waits for Nuxt to hydrate the page: a gesture before the hydration reaches no handler. Nuxt exposes `useNuxtApp` on the window. */
export async function waitForHydration(page: Page) {
  await page.waitForFunction(() => (window as { useNuxtApp?: () => { isHydrating?: boolean } }).useNuxtApp?.().isHydrating === false)
}

export async function gotoHydrated(page: Page, url: string) {
  await page.goto(url)
  await waitForHydration(page)
}
