import type { Locator, Page } from '@playwright/test'

/**
 * Drags a file of the disk over the middle of an element, as a person does from a
 * folder, then drops it there with `drop`. The drag goes through the browser,
 * which opens a file that the page leaves to it. Chromium alone takes it.
 */
export async function dragFile(page: Page, target: Locator, file: string) {
  // Waits until the element is in the window and has stopped moving.
  await target.hover({ trial: true })
  const { x, y, width, height } = (await target.boundingBox())!
  const devtools = await page.context().newCDPSession(page)
  const at = { x: x + width / 2, y: y + height / 2, data: { items: [], files: [file], dragOperationsMask: 1 } }
  await devtools.send('Input.dispatchDragEvent', { type: 'dragEnter', ...at })
  await devtools.send('Input.dispatchDragEvent', { type: 'dragOver', ...at })
  return { drop: () => devtools.send('Input.dispatchDragEvent', { type: 'drop', ...at }) }
}
