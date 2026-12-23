import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'

/** Creates a folder of the catalog, from a page of the studio open in the session of the owner. */
export async function createFolder(page: Page, folder: { slug: string, title: string, parent?: string }) {
  const created = await page.evaluate(body => fetch('/api/admin/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then(response => response.status), folder)
  expect(created).toBe(201)
}
