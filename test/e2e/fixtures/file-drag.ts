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

/**
 * Keeps, for each event of a file dragged over the page or one of its frames
 * from now on, whether they handled it, which keeps the file from the browser
 * (see `dragFile`). The browser sends several while the file stays in place.
 */
export async function recordDrags(page: Page): Promise<() => Promise<boolean[]>> {
  const frames = page.frames()
  await Promise.all(frames.map(frame => frame.evaluate(() => {
    const handledDrags: boolean[] = []
    Object.assign(globalThis, { handledDrags })
    // Caught before the listeners of the page, which may stop it, and read once
    // it has reached them.
    addEventListener('dragover', event => setTimeout(() => handledDrags.push(event.defaultPrevented)), true)
  })))
  return async () => (await Promise.all(frames.map(frame => frame.evaluate(() => (globalThis as unknown as { handledDrags: boolean[] }).handledDrags)))).flat()
}
