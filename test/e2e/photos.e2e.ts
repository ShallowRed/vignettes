import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const DECK = '/slides/photos'
type Side = 'top' | 'right' | 'bottom' | 'left'

// The slides of `photos.md`, by index, with the edges their media reaches.
const PHOTOS: [name: string, sides: Side[]][] = [
  ['on the cover', ['top', 'right', 'bottom']],
  ['on the right', ['top', 'right', 'bottom']],
  ['on the left', ['top', 'bottom', 'left']],
  ['at the top', ['top', 'right', 'left']],
  ['at the bottom', ['right', 'bottom', 'left']],
  ['in contain', []],
  ['of a page', []],
]

/** The edges of `container` that the media pane of `section` reaches, or runs past, to half a pixel. */
function reached(page: Page, section: string, container: string): Promise<Side[]> {
  return page.evaluate(([section, container]) => {
    const slide = document.querySelector(section!)!
    const media = slide.querySelector('.slide-media-pane')!.getBoundingClientRect()
    const box = slide.closest(container!)!.getBoundingClientRect()
    return ([['top', box.top - media.top], ['right', media.right - box.right], ['bottom', media.bottom - box.bottom], ['left', box.left - media.left]] as [Side, number][])
      .filter(([, past]) => past > -0.5)
      .map(([side]) => side)
  }, [section, container])
}

for (const [width, height] of [[1280, 720], [1000, 1100]] as const) {
  test(`a photo beside the text reaches the edges of a screen of ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    for (const [index, [name, sides]] of PHOTOS.entries()) {
      await page.goto(`${DECK}#/${index}`)
      await expect(page.locator('.reveal.ready')).toHaveCount(1)
      await expect.poll(() => reached(page, '.reveal .slides > section.present', '.reveal'), name).toEqual(sides)
    }
  })
}

test('a photo beside the text reaches the edges of the printed page', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The print view exports in Chromium.')
  await page.addInitScript(() => window.print = () => {})
  await page.goto(`${DECK}?print-pdf`)
  await expect(page.locator('.pdf-page')).toHaveCount(PHOTOS.length)
  for (const [index, [name, sides]] of PHOTOS.entries())
    await expect.poll(() => reached(page, `.pdf-page:nth-child(${index + 1} of .pdf-page) > section`, '.pdf-page'), name).toEqual(sides)
})

/** Whether the photo of the slide shown meets the first element of `selector` on that slide. */
function meets(page: Page, selector: string): Promise<boolean> {
  return page.locator('.reveal .slides > section.present').evaluate((slide, selector) => {
    const media = slide.querySelector('.slide-media-pane')!.getBoundingClientRect()
    const box = slide.querySelector(selector)!.getBoundingClientRect()
    return media.left < box.right && media.right > box.left && media.top < box.bottom && media.bottom > box.top
  }, selector)
}

test('a photo beside the text leaves the bloc marque in view', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The geometry comes from the theme stylesheet; Chromium is enough to keep its rules.')
  // The logo of the operator is an SVG without dimensions, and two lines of the title wrap if it narrows them.
  for (const index of [0, 1, 2, 3, 4]) {
    await page.goto(`/slides/marque-et-photos#/${index}`)
    await expect(page.locator('.reveal.ready')).toHaveCount(1)
    await expect.poll(() => meets(page, '.slide-brand'), `slide ${index}`).toBe(false)
  }

  // Without the logo of the operator, the photo takes the full height, and the long title wraps beside it.
  await page.goto('/slides/marque-et-photos#/1')
  await page.locator('.reveal .slides > section.present .slide-brand__operator').evaluate(logo => logo.remove())
  await expect.poll(() => reached(page, '.reveal .slides > section.present', '.reveal')).toEqual(['top', 'right', 'bottom'])
  expect(await meets(page, '.slide-brand')).toBe(false)
})

test('the arrows and the slide number read on an image behind the text, on the screen and on the printed page', async ({ page, browserName }) => {
  const white = 'rgb(255, 255, 255)'
  for (const [at, kind] of [['1/1', 'media-veil'], ['1/2', 'media-card']]) {
    await page.goto(`/slides/liens-sur-fond-sombre#/${at}`)
    await expect(page.locator(`.reveal .slides section.present.${kind}`)).toHaveCount(1)
    await expect(page.locator('.reveal .controls')).toHaveCSS('color', white)
    await expect(page.locator('.reveal .controls')).toHaveCSS('filter', /drop-shadow/)
    await expect(page.locator('.reveal > .slide-number')).toHaveCSS('color', white)
    await expect(page.locator('.reveal > .slide-number')).toHaveCSS('text-shadow', /3px/)
  }

  if (browserName !== 'chromium')
    return
  await page.addInitScript(() => window.print = () => {})
  await page.goto('/slides/liens-sur-fond-sombre?print-pdf')
  await expect(page.locator('.pdf-page:has(> section.media-card) > .slide-number')).toHaveCSS('color', white)
})

test('the arrows, the slide number and the pinned link read beside a photo and over it', async ({ page }) => {
  const white = 'rgb(255, 255, 255)'
  const controls = page.locator('.reveal .controls')
  const link = page.locator('.reveal .slides > section.present .slide-quicklink')
  const open = async (index: number) => {
    await page.goto(`${DECK}#/${index}`)
    await expect(page.locator('.reveal.ready')).toHaveCount(1)
  }

  await open(1)
  await expect(controls).toHaveCSS('color', white)
  await expect(page.locator('.reveal > .slide-number')).toHaveCSS('color', white)
  await expect.poll(() => meets(page, '.slide-quicklink')).toBe(false)

  await open(2)
  await expect(controls).not.toHaveCSS('color', white)
  await expect.poll(() => meets(page, '.slide-quicklink')).toBe(false)
  // Playwright refuses a click on a line of the link that another element covers.
  await link.click({ trial: true, position: { x: await link.evaluate(a => a.getClientRects()[0]!.left - a.getBoundingClientRect().left + 5), y: 5 } })

  await open(4)
  await expect(link).toHaveCSS('color', white)
  await link.click({ trial: true })
})

test('the pinned link and the links of the text read on a dark section and on an image behind the text', async ({ page }) => {
  const [white, blue, grey, paleBlue] = ['rgb(255, 255, 255)', 'rgb(0, 0, 145)', 'rgb(58, 58, 58)', 'rgb(227, 227, 253)']
  const slide = page.locator('.reveal .slides section.present:not(.stack)')
  for (const [at, title, question, link] of [['0', 'Une couverture claire', grey, blue], ['1', 'Une section sur fond bleu', paleBlue, white], ['1/1', 'Une image sous un voile', white, white], ['1/2', 'Une image sans voile', grey, blue]] as const) {
    await page.goto(`/slides/liens-sur-fond-sombre#/${at}`)
    await expect(page.locator('.reveal.ready')).toHaveCount(1)
    await expect(slide.getByRole('heading')).toHaveText(title)
    await expect(slide.locator('.slide-quicklink-prefix')).toHaveCSS('color', question)
    await expect(slide.locator('.slide-quicklink')).toHaveCSS('color', link)
    await expect(slide.locator('p a').first()).toHaveCSS('color', link)
  }
  // Outside the card, on the image, the pinned link has the surface of the card.
  await expect(slide.locator('.slide-quicklink-wrapper')).toHaveCSS('background-color', white)
})

test('the pinned link stands under the card of the text, on a computer and on a phone', async ({ page }) => {
  const gap = (slide: Locator) => slide.evaluate(section => section.querySelector('.slide-quicklink-wrapper')!.getBoundingClientRect().top - section.querySelector('.slide-content-pane')!.getBoundingClientRect().bottom)
  await page.goto('/slides/liens-sur-fond-sombre#/1/2')
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect.poll(() => gap(page.locator('.reveal .slides section.media-card'))).toBeGreaterThan(0)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/slides/liens-sur-fond-sombre')
  await expect.poll(() => gap(page.locator('.scroll-page section.media-card'))).toBeGreaterThan(0)
})

test('a photo beside the text stays inside the screen of a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(DECK)
  await expect(page.locator('.reveal-scroll.ready, .reveal-scroll .reveal.ready').first()).toBeVisible()
  const panes = page.locator('.scroll-page .slide-media-pane.fit-cover')
  await expect(panes).not.toHaveCount(0)
  const past = () => panes.evaluateAll(all => all.filter((pane) => {
    const { left, right } = pane.getBoundingClientRect()
    return left < 0 || right > window.innerWidth
  }).length)
  await expect.poll(past).toBe(0)

  const link = page.locator('.scroll-page .layout-media-left .slide-quicklink')
  await link.scrollIntoViewIfNeeded()
  await expect(link).toHaveCSS('color', 'rgb(255, 255, 255)')
  await link.click({ trial: true })
})
