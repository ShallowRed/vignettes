import type { Locator, Page, Request } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { gotoHydrated } from './fixtures/hydration.ts'
import { DECKS, SERVERS, signInAsEditor, signInAsOwner, STUDIO } from './fixtures/servers.ts'

function sampleDeck(captureSrc = '/images/placeholder.svg'): string {
  return `---
title: "Revue commentaires"
status: public
theme: dsfr
lang: fr
syntax:
  split: heading
---

# Revue commentaires

## Capture principale

:layout{screen}

::StoryFrame{src="${captureSrc}" type="image" fit="contain" ratio="1000/520" lightbox label="Capture principale" href="https://example.com/story"}
::

## Pile verticale

:layout{screen}

::StoryFrame{src="http://127.0.0.1:${SERVERS.first.port}/page-integree.html" type="iframe" label="Story interactive"}
::

### Capture rognée

:layout{screen}

::StoryFrame{src="/images/placeholder.svg" type="image" fit="cover" ratio="1/1" label="Capture cover"}
::
`
}

async function createPublishedDeck(page: Page, baseUrl: string, slug: string, raw = sampleDeck()) {
  await gotoHydrated(page, `${baseUrl}/`)
  const created = await page.evaluate(async ({ slug, raw }) => {
    const createRes = await fetch('/api/presentations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ slug, raw }),
    })
    if (!createRes.ok)
      return { ok: false, step: 'create', status: createRes.status }
    const publishRes = await fetch(`/api/presentations/${encodeURIComponent(slug)}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    return { ok: publishRes.ok, step: 'publish', status: publishRes.status }
  }, { slug, raw })
  expect(created).toEqual({ ok: true, step: 'publish', status: 200 })
}

async function republishDeck(page: Page, slug: string, raw: string) {
  const result = await page.evaluate(async ({ slug, raw }) => {
    const saveRes = await fetch(`/api/presentations/${encodeURIComponent(slug)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ raw }),
    })
    if (!saveRes.ok)
      return { ok: false, step: 'draft', status: saveRes.status }
    const pubRes = await fetch(`/api/presentations/${encodeURIComponent(slug)}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    return { ok: pubRes.ok, step: 'publish', status: pubRes.status }
  }, { slug, raw })
  expect(result).toEqual({ ok: true, step: 'publish', status: 200 })
}

/** Opens a deck at `path`, once its slide is in place. */
async function openDeck(page: Page, path: string) {
  await page.goto(path)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.locator('.deck-veil')).toBeHidden()
}

async function toggleComments(page: Page) {
  await page.locator('.deck-controls').hover()
  await page.getByRole('button', { name: 'Comments' }).click()
}

function commentsOf(page: Page) {
  const sidebar = page.locator('.deck-comment-sidebar')
  return {
    sidebar,
    composer: sidebar.locator('[data-comment-composer]'),
    addComment: sidebar.locator('header').getByRole('button', { name: 'Add comment', exact: true }),
    threads: sidebar.locator('[data-comment-thread]'),
    pin: page.locator('[data-comment-pin]'),
    banner: page.locator('.deck-comment-pin-banner'),
    notice: page.locator('[data-comment-notice]'),
    capture: page.locator('.reveal .slides section#capture-principale .story-frame__media img'),
    enlarged: page.locator('.r-overlay img'),
  }
}

/** Writes a comment through the route, from the page of the studio that `createPublishedDeck` leaves open. */
async function seedComment(page: Page, slug: string, comment: Record<string, unknown>) {
  const status = await page.evaluate(({ slug, comment }) => fetch(`/api/presentations/${slug}/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(comment),
  }).then(response => response.status), { slug, comment })
  expect(status).toBe(201)
}

function captureComment(xRatio: number, yRatio: number, body: string) {
  return {
    slideIndexH: 1,
    slideSlug: 'capture-principale',
    frameIndex: 0,
    frameKind: 'image',
    frameSrc: '/images/placeholder.svg',
    xRatio,
    yRatio,
    body,
  }
}

/** A comment on a point the crop of its frame hides. */
function clippedComment() {
  return {
    ...captureComment(0.05, 0.5, 'Clipped edge detail'),
    slideIndexH: 2,
    slideIndexV: 1,
    slideSlug: 'capture-rognee',
  }
}

async function pointIn(element: Locator, x: number, y: number) {
  const box = (await element.boundingBox())!
  return [box.x + box.width * x, box.y + box.height * y] as const
}

/** The tip of a pin, in the image as `object-fit` draws it: the lightbox never enlarges past the natural size. */
function tipIn(image: Locator, pin: string, fit: 'contain' | 'scale-down') {
  return image.evaluate((element, { pin, fit }) => {
    const img = element as HTMLImageElement
    const box = img.getBoundingClientRect()
    const tip = document.querySelector(pin)!.getBoundingClientRect()
    const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight, fit === 'contain' ? Infinity : 1)
    return [
      0.5 + (tip.x + tip.width / 2 - box.x - box.width / 2) / (img.naturalWidth * scale),
      0.5 + (tip.bottom - box.y - box.height / 2) / (img.naturalHeight * scale),
    ] as const
  }, { pin, fit })
}

async function expectTipAt(pin: Locator, point: () => Promise<readonly [number, number]>) {
  await expect(async () => {
    const [x, y] = await point()
    const [tipX, tipY] = await pointIn(pin, 0.5, 1)
    expect(Math.hypot(tipX - x, tipY - y)).toBeLessThan(2)
  }).toPass({ timeout: 5000 })
}

async function expectTipInCapture(capture: Locator, [x, y]: readonly [number, number]) {
  await expect(async () => {
    const tip = await tipIn(capture, '[data-comment-pin]', 'contain')
    expect(Math.abs(tip[0] - x)).toBeLessThan(0.01)
    expect(Math.abs(tip[1] - y)).toBeLessThan(0.01)
  }).toPass({ timeout: 5000 })
}

/** Resizes the window, and waits for the slide to take its new scale. */
async function resizeSlide(page: Page, content: Locator, size: { width: number, height: number }) {
  const { width } = (await content.boundingBox())!
  await page.setViewportSize(size)
  await expect.poll(async () => (await content.boundingBox())!.width).not.toBeCloseTo(width, 0)
}

test('anonymous visitor sees no comments control on a public deck', async ({ page }) => {
  await openDeck(page, '/slides/composants')

  await page.locator('.deck-controls').hover()
  await expect(page.getByRole('button', { name: 'Comments' })).toHaveCount(0)
  await expect(page.locator('.deck-comment-sidebar')).toHaveCount(0)
})

test.describe('comments pinned and discussed on a published deck', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Geometry and full interaction flow run on Chromium.')

  let slug: string

  test.beforeEach(async ({ page }) => {
    slug = `e2e-comments-${randomBytes(4).toString('hex')}`
    await signInAsOwner(page)
    await createPublishedDeck(page, `http://${SERVERS.first.host}`, slug)
    await page.setViewportSize({ width: 1440, height: 900 })
  })

  test('a pin placed on a capture keeps its point at another width and after the sidebar closes', async ({ page }) => {
    const { sidebar, composer, addComment, threads, pin, capture } = commentsOf(page)
    await openDeck(page, `/slides/${slug}#/1`)
    await toggleComments(page)
    await expect(sidebar).toBeVisible()

    await addComment.click()
    const clicked = await pointIn(capture, 0.35, 0.45)
    await page.mouse.click(...clicked)
    await expect(page.locator('.r-overlay')).toHaveCount(0)
    await composer.locator('textarea').fill('Check spacing')
    await composer.getByRole('button', { name: 'Post' }).click()
    await expect(threads).toContainText('Check spacing')
    await expectTipAt(pin, async () => clicked)
    const placed = await tipIn(capture, '[data-comment-pin]', 'contain')

    await resizeSlide(page, capture, { width: 960, height: 700 })
    await expectTipInCapture(capture, placed)

    await sidebar.getByRole('button', { name: 'Close' }).first().click()
    await expect(sidebar).toHaveCount(0)
    await toggleComments(page)
    await expectTipInCapture(capture, placed)
  })

  test('a pin placed on the slide, outside a capture, keeps its point at another width', async ({ page }) => {
    const { composer, addComment, pin } = commentsOf(page)
    const heading = page.locator('.reveal .slides section#capture-principale h2')
    await openDeck(page, `/slides/${slug}#/1`)
    await toggleComments(page)
    await addComment.click()
    const clicked = await pointIn(heading, 0.1, 0.5)
    await page.mouse.click(...clicked)
    await composer.locator('textarea').fill('Slide-level heading note')
    await composer.getByRole('button', { name: 'Post' }).click()
    await expectTipAt(pin, async () => clicked)

    await resizeSlide(page, heading, { width: 960, height: 700 })
    await expectTipAt(pin, () => pointIn(heading, 0.1, 0.5))
  })

  test('the pins stay hidden while the slide moves and in the overview', async ({ page }) => {
    const { threads, pin } = commentsOf(page)
    await seedComment(page, slug, captureComment(0.35, 0.45, 'Check spacing'))
    await openDeck(page, `/slides/${slug}`)
    await toggleComments(page)
    await expect(threads).toContainText('Check spacing')

    // Follows each frame of the transition, until the pin has been on screen for ten frames.
    const report = await page.evaluate(async () => {
      const slides = document.querySelector('.reveal .slides')!
      const shown: { moving: boolean, left: number, top: number }[] = []
      let movingFrames = 0
      document.querySelector<HTMLButtonElement>('.reveal .controls .navigate-right')!.click()
      while (shown.length < 10) {
        await new Promise(requestAnimationFrame)
        const moving = [...slides.querySelectorAll(':scope > section')].some(section => section.getAnimations().some(animation => animation.playState === 'running'))
        if (moving)
          movingFrames++
        const box = document.querySelector('[data-comment-pin]')?.getBoundingClientRect()
        if (box)
          shown.push({ moving, left: box.left, top: box.top })
      }
      return {
        movingFrames,
        shownWhileMoving: shown.filter(({ moving }) => moving).length,
        drift: Math.max(...shown.map(({ left, top }) => Math.hypot(left - shown[0]!.left, top - shown[0]!.top))),
      }
    })
    expect(report.movingFrames).toBeGreaterThan(0)
    expect(report.shownWhileMoving).toBe(0)
    expect(report.drift).toBeLessThan(1.5)

    await page.keyboard.press('o')
    await expect(page.locator('.reveal.overview')).toHaveCount(1)
    await expect(pin).toHaveCount(0)
    await page.keyboard.press('o')
    await expect(page.locator('.reveal.overview')).toHaveCount(0)
    await expect(pin).toBeVisible()
  })

  test('a pin dropped outside the slide returns to its point, and dropped on the capture keeps its new point after a reload', async ({ page }) => {
    const { pin, capture } = commentsOf(page)
    const dragTip = async (x: number, y: number) => {
      const [gripX, gripY] = await pointIn(pin, 0.5, 0.5)
      const [tipX, tipY] = await pointIn(pin, 0.5, 1)
      await page.mouse.move(gripX, gripY)
      await page.mouse.down()
      await page.mouse.move(x + gripX - tipX, y + gripY - tipY, { steps: 10 })
      await page.mouse.up()
    }
    await seedComment(page, slug, captureComment(0.35, 0.45, 'Check spacing'))
    await openDeck(page, `/slides/${slug}#/1`)
    await toggleComments(page)
    await expectTipInCapture(capture, [0.35, 0.45])

    const moves: Request[] = []
    page.on('request', request => request.method() === 'PATCH' && moves.push(request))
    await dragTip(4, 4)
    await expectTipInCapture(capture, [0.35, 0.45])

    const target = await pointIn(capture, 0.68, 0.3)
    await dragTip(...target)
    await expectTipAt(pin, async () => target)
    await expect.poll(async () => (await moves.at(-1)?.response())?.ok()).toBe(true)
    // The drop outside the slide sent nothing.
    expect(moves).toHaveLength(1)

    await page.reload()
    await expect(page.locator('.deck-veil')).toBeHidden()
    await toggleComments(page)
    await expectTipAt(pin, async () => target)
  })

  test('a comment on a live frame names the frame and has no pin', async ({ page }) => {
    const { composer, addComment, threads, pin } = commentsOf(page)
    await openDeck(page, `/slides/${slug}#/2/0`)
    await toggleComments(page)
    await addComment.click()
    await page.locator('.reveal .slides section.present .story-frame__media[data-story-frame-kind="iframe"]').click()
    await expect(composer).toContainText('Story interactive')
    await composer.locator('textarea').fill('Check interactive focus state')
    await composer.getByRole('button', { name: 'Post' }).click()
    await expect(threads).toContainText('Check interactive focus state')
    await expect(pin).toHaveCount(0)
  })

  test('a pin outside a cropped capture shows on the whole image, which the sidebar uncovers on a narrow window', async ({ page }) => {
    const { sidebar, threads, pin, enlarged } = commentsOf(page)
    const openFullscreen = sidebar.getByRole('button', { name: 'Open fullscreen' })
    const enlargedPin = page.locator('[data-comment-lightbox-pin]')
    await seedComment(page, slug, clippedComment())
    await openDeck(page, `/slides/${slug}#/2/1`)
    // Reveal writes the id of the slide in the address, which the reload reads.
    await expect(page).toHaveURL(/#\/pile-verticale$/)
    await page.reload()
    await expect(page.locator('.deck-veil')).toBeHidden()
    await toggleComments(page)
    await expect(threads).toContainText('Outside cropped frame')
    await expect(pin).toHaveCount(0)
    await openFullscreen.click()
    await expect(enlarged).toBeVisible()
    await expect(enlargedPin).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.r-overlay')).toHaveCount(0)

    await page.setViewportSize({ width: 700, height: 900 })
    await openFullscreen.click()
    await expect(sidebar).toBeHidden()
    await enlargedPin.click()
    await expect(sidebar).toBeVisible()
    // The shortcut closes the sidebar, then opens it over the capture.
    await openFullscreen.click()
    await expect(sidebar).toBeHidden()
    await page.keyboard.press('c')
    await page.keyboard.press('c')
    await expect(sidebar).toBeVisible()
  })

  test('starting a comment closes the help that covers the slide', async ({ page }) => {
    const { addComment } = commentsOf(page)
    await openDeck(page, `/slides/${slug}#/2/1`)
    await toggleComments(page)
    // This capture opens no lightbox: a click on it leaves the help to close.
    await page.locator('.reveal .slides section.present .story-frame__media img').click()
    await page.keyboard.press('Shift+?')
    await expect(page.locator('.r-overlay-help')).toBeVisible()
    await addComment.click()
    await expect(page.locator('.r-overlay')).toHaveCount(0)
  })

  test('a thread shows its text as written, and takes replies, corrections, a resolution and a reopening', async ({ page }) => {
    const { sidebar, threads } = commentsOf(page)
    const body = 'Check spacing <img src=x onerror=alert(1)>'
    await seedComment(page, slug, captureComment(0.35, 0.45, body))
    await openDeck(page, `/slides/${slug}#/1`)
    await toggleComments(page)
    await expect(threads).toContainText(body)
    await expect(threads.locator('p img')).toHaveCount(0)

    await threads.getByRole('button', { name: 'Reply' }).click()
    await threads.locator('textarea').fill('First reply')
    await threads.getByRole('button', { name: 'Reply', exact: true }).click()
    await expect(threads).toContainText('First reply')

    const reply = threads.locator('ol > li').nth(1)
    await reply.hover()
    await reply.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await expect(threads.locator('textarea')).toBeFocused()
    await threads.locator('textarea').fill('Updated reply')
    await threads.getByRole('button', { name: 'Save' }).click()
    await expect(threads).toContainText('Updated reply')

    await reply.hover()
    await reply.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await reply.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(threads).not.toContainText('Updated reply')
    await expect(threads).toContainText(body)

    await threads.getByRole('button', { name: 'Reply' }).click()
    await threads.locator('textarea').fill('Fixed spacing, closing now')
    await threads.getByRole('button', { name: 'Reply and resolve' }).click()
    await sidebar.getByRole('button', { name: /^Resolved/ }).click()
    await expect(threads).toContainText('Fixed spacing, closing now')
    await threads.getByRole('button', { name: 'Reopen' }).focus()
    await page.keyboard.press('Enter')
    await expect(threads).toHaveCount(0)
    await expect(sidebar.locator(':focus')).toHaveCount(1)
    await sidebar.getByRole('button', { name: /^Open \d/ }).click()
    await expect(threads).toContainText('Fixed spacing, closing now')
  })

  test('with the keyboard, the focus follows the comments and the keys of a menu stay out of the deck', async ({ page }) => {
    const { sidebar, composer, addComment, threads, pin, notice } = commentsOf(page)
    const slide = page.locator('.reveal .slides section.present#capture-principale')
    await seedComment(page, slug, captureComment(0.35, 0.45, 'Check spacing'))
    await openDeck(page, `/slides/${slug}#/1`)

    // The arrows still drive the deck from the sidebar, which Escape closes.
    await page.keyboard.press('c')
    await expect(sidebar).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(slide).toHaveCount(0)
    await page.keyboard.press('ArrowRight')
    await expect(slide).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(sidebar).toHaveCount(0)
    await expect(page.locator('.reveal.overview')).toHaveCount(0)

    // The command that opens the sidebar takes the focus back.
    const command = page.getByRole('button', { name: 'Comments, 1 open' })
    await page.locator('.deck-controls__toggle').focus()
    await command.focus()
    await page.keyboard.press('Space')
    await expect(sidebar).toBeFocused()
    await expect(slide).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(command).toBeFocused()
    await page.keyboard.press('Space')
    await expect(sidebar).toBeFocused()

    // In the menu of a comment, the arrows, a letter and Escape act on the menu alone.
    const menu = threads.getByRole('button', { name: 'More actions' })
    await menu.press('Enter')
    await expect(page.getByRole('menu')).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('o')
    await page.keyboard.press('Escape')
    await expect(menu).toBeFocused()
    await expect(slide).toHaveCount(1)
    await expect(page.locator('.reveal.overview')).toHaveCount(0)

    // A deletion asks first, and Escape gives it up.
    await menu.press('Enter')
    await page.getByRole('menuitem', { name: 'Delete' }).press('Enter')
    await expect(threads.locator('[data-comment-confirm]').getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toBeFocused()

    await pin.focus()
    await page.keyboard.press('Space')
    await expect(slide).toHaveCount(1)

    await sidebar.getByRole('button', { name: 'Comment on this slide' }).press('Enter')
    await expect(composer.locator('textarea')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(addComment).toBeFocused()
    await sidebar.getByRole('button', { name: 'Comment on this slide' }).press('Enter')
    await page.keyboard.type('Second comment')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(threads.filter({ hasText: 'Second comment' })).toBeFocused()

    // A comment resolved by mistake opens again from the message that says it.
    await threads.filter({ hasText: 'Check spacing' }).getByRole('button', { name: 'Resolve' }).press('Enter')
    await expect(notice).toHaveText('Comment resolved.')
    await expect(threads).toHaveCount(1)
    await expect(sidebar.locator(':focus')).toHaveCount(1)
    await sidebar.getByRole('button', { name: 'Reopen' }).press('Enter')
    await expect(threads).toHaveCount(2)

    await threads.filter({ hasText: 'Second comment' }).getByRole('button', { name: 'More actions' }).press('Enter')
    await page.getByRole('menuitem', { name: 'Delete' }).press('Enter')
    await threads.locator('[data-comment-confirm]').getByRole('button', { name: 'Delete' }).press('Enter')
    await expect(threads).toHaveCount(1)
    await expect(sidebar.or(sidebar.locator('*')).and(page.locator(':focus'))).toHaveCount(1)
  })

  test('the replies stay when the first message of a comment is deleted', async ({ page }) => {
    const { sidebar, threads } = commentsOf(page)
    const messages = threads.locator('[data-comment-message]')
    const deleteFrom = async (menu: Locator) => {
      await menu.press('Enter')
      await page.getByRole('menuitem', { name: 'Delete' }).press('Enter')
      await threads.locator('[data-comment-confirm]').getByRole('button', { name: 'Delete' }).press('Enter')
    }
    await seedComment(page, slug, captureComment(0.35, 0.45, 'Check spacing'))
    await openDeck(page, `/slides/${slug}#/1`)
    await toggleComments(page)
    await threads.getByRole('button', { name: 'Reply' }).click()
    await page.keyboard.type('Aligned')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(messages).toHaveCount(2)

    await deleteFrom(threads.getByRole('button', { name: 'More actions' }).first())
    await expect(messages).toHaveText(['Message deleted', /Aligned/])
    await expect(sidebar.or(sidebar.locator('*')).and(page.locator(':focus'))).toHaveCount(1)
    await page.reload()
    await toggleComments(page)
    await expect(messages).toHaveText(['Message deleted', /Aligned/])

    await page.setViewportSize({ width: 390, height: 844 })
    await threads.getByRole('button', { name: 'Show on the slide' }).click()
    await expect(page.locator('[data-comment-shown] p')).toHaveText('Aligned')
    await page.locator('[data-comment-shown] button').click()

    await deleteFrom(messages.last().getByRole('button', { name: 'More actions' }))
    await expect(threads).toHaveCount(0)
  })

  test('a button clicked with the mouse leaves the space bar to the deck', async ({ page }) => {
    await openDeck(page, `/slides/${slug}#/0`)
    const command = page.getByRole('button', { name: 'Comments' })
    await page.locator('.deck-controls').hover()
    await command.click()
    await command.click()
    await expect(command).toBeFocused()
    await page.keyboard.press('Space')
    await expect(page.locator('.reveal .slides section.present#capture-principale')).toHaveCount(1)
    await expect(page.locator('.deck-comment-sidebar')).toHaveCount(0)
  })

  test('the pin of a thread moves from its menu, with the arrow keys or with a click', async ({ page }) => {
    const { sidebar, threads, pin, banner, capture, notice } = commentsOf(page)
    const move = async () => {
      await threads.getByRole('button', { name: 'More actions' }).click()
      await page.getByRole('menuitem', { name: 'Move the pin' }).click()
      await expect(banner).toContainText('Click the new spot')
      await expect(banner).toBeFocused()
    }
    await seedComment(page, slug, captureComment(0.35, 0.45, 'Check spacing'))
    // The menu leads to the slide of the pin first.
    await openDeck(page, `/slides/${slug}#/0`)
    await toggleComments(page)
    await move()
    await expectTipInCapture(capture, [0.35, 0.45])
    const [x, y] = await pointIn(pin, 0.5, 1)
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('ArrowDown')
    await expectTipAt(pin, async () => [x + 40, y + 8])
    await page.keyboard.press('Escape')
    await expectTipAt(pin, async () => [x, y])

    // Each button that gives the move up answers Enter itself.
    for (const cancel of [banner, sidebar.locator('header')]) {
      await move()
      await page.keyboard.press('Shift+ArrowRight')
      await cancel.getByRole('button', { name: 'Cancel' }).press('Enter')
      await expect(banner).toHaveCount(0)
      await expectTipAt(pin, async () => [x, y])
      await expect(notice).toBeEmpty()
    }

    await move()
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(banner).toHaveCount(0)
    await expect(notice).toHaveText('Pin moved.')
    await expectTipAt(pin, async () => [x + 40, y + 8])

    // The arrow keys move the pin wherever the focus is, and Enter alone moves nothing.
    const [left, top] = [x + 40, y + 8]
    const slide = page.locator('.reveal .slides section.present#capture-principale')
    const moves: string[] = []
    page.on('request', request => request.method() === 'PATCH' && moves.push(request.url()))
    for (const leaveBanner of [
      () => pin.focus(),
      () => page.mouse.click(5, 300),
      () => sidebar.getByRole('heading', { name: 'Comments' }).click(),
    ]) {
      await move()
      await leaveBanner()
      await page.keyboard.press('ArrowRight')
      await expectTipAt(pin, async () => [left + 8, top])
      await expect(slide).toHaveCount(1)
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('Enter')
      await expect(banner).toHaveCount(0)
      await expectTipAt(pin, async () => [left, top])
    }
    await move()
    for (let i = 0; i < 20; i++)
      await page.keyboard.press('Shift+ArrowUp')
    await expect(pin).toBeInViewport()
    await page.keyboard.press('Escape')
    expect(moves).toEqual([])

    // A correction being written stays open while its pin moves.
    await threads.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await expect(threads.locator('textarea')).toBeFocused()
    await move()
    const target = await pointIn(capture, 0.7, 0.3)
    await page.mouse.click(...target)
    await expect(banner).toHaveCount(0)
    await expectTipAt(pin, async () => target)
    expect(moves).toHaveLength(1)
  })

  test('a pin the crop of its frame hides moves with the arrow keys from the edge of the frame', async ({ page }) => {
    const { threads, pin, notice } = commentsOf(page)
    await seedComment(page, slug, clippedComment())
    await openDeck(page, `/slides/${slug}#/2/1`)
    await toggleComments(page)
    await expect(threads).toContainText('Outside cropped frame')
    await threads.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Move the pin' }).click()
    await expect(pin).toBeVisible()
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('Enter')
    await expect(notice).toHaveText('Pin moved.')
    await expect(threads).not.toContainText('Outside cropped frame')
    await expect(pin).toBeVisible()
  })

  test('on a phone, a thread shows its place on the slide, and its pin moves with a tap', async ({ page }) => {
    const { sidebar, threads, pin, capture, notice } = commentsOf(page)
    const shown = page.locator('[data-comment-shown]')
    await seedComment(page, slug, captureComment(0.68, 0.3, 'Check spacing'))
    await page.setViewportSize({ width: 390, height: 844 })
    await openDeck(page, `/slides/${slug}`)
    await page.keyboard.press('c')
    // The deck under the sidebar is out of reach.
    await expect(page.locator('.studio-deck-stage')).toHaveAttribute('inert')
    await threads.getByRole('button', { name: 'Show on the slide' }).click()
    await expect(sidebar).toBeHidden()
    await expect(shown).toContainText('Check spacing')
    await expect(pin).toBeInViewport({ ratio: 1 })
    await expectTipInCapture(capture, [0.68, 0.3])

    // A capture enlarged meanwhile leaves the sidebar aside.
    await capture.click()
    await expect(page.locator('.deck-comment-lightbox-layer').getByRole('button', { name: 'Add comment' })).toBeVisible()
    await expect(shown).toHaveCount(0)
    await page.locator('.r-overlay-close').click()
    await expect(sidebar).toBeHidden()

    await shown.getByRole('button', { name: 'Comments' }).click()
    await expect(sidebar).toBeVisible()
    await threads.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Move the pin' }).click()
    await expect(sidebar).toBeHidden()
    const target = await pointIn(capture, 0.3, 0.6)
    await page.mouse.click(...target)
    await expectTipAt(pin, async () => target)
    await expect(notice).toHaveText('Pin moved.')
    await expect(shown).toBeVisible()
    await pin.click()
    await expect(sidebar).toBeVisible()
  })

  test('on a phone, the sidebar covers the deck and leaves it to place a pin', async ({ page }) => {
    const { sidebar, addComment, pin, banner, capture } = commentsOf(page)
    await seedComment(page, slug, captureComment(0.68, 0.3, 'Check spacing'))
    await page.setViewportSize({ width: 390, height: 844 })
    await openDeck(page, `/slides/${slug}#/1`)
    await expect(page.locator('.scroll-page').first()).toBeVisible()
    await page.locator('.deck-controls__toggle').click()
    await page.getByRole('button', { name: 'Comments' }).click()
    await expect(sidebar).toBeVisible()
    expect((await sidebar.boundingBox())!.width).toBeGreaterThanOrEqual(380)

    await addComment.click()
    await expect(sidebar).toBeHidden()
    await expect(pin).toBeVisible()
    await expectTipInCapture(capture, [0.68, 0.3])
    await banner.getByRole('button', { name: 'Cancel' }).click()
    await expect(sidebar).toBeVisible()
    await sidebar.getByRole('button', { name: 'Close' }).first().click()
    await expect(sidebar).toHaveCount(0)
  })

  test('a text being written stays while its author changes slide, places the pin again or closes the sidebar', async ({ page }) => {
    const { sidebar, composer, addComment, threads, pin, capture } = commentsOf(page)
    const field = threads.locator('textarea')
    await seedComment(page, slug, captureComment(0.35, 0.45, 'Check spacing'))
    await openDeck(page, `/slides/${slug}#/0`)
    await toggleComments(page)

    // The title of the slide leads to it, and the keyboard stays on the deck.
    await threads.getByRole('button', { name: 'Reply' }).click()
    await expect(field).toBeFocused()
    await field.fill('Looking at the slide first')
    await threads.getByRole('button', { name: 'Slide 2' }).click()
    await expect(pin).toBeVisible()
    await expect(field).toHaveValue('Looking at the slide first')
    await expect(field).not.toBeFocused()

    await addComment.click()
    await page.mouse.click(...await pointIn(capture, 0.6, 0.6))
    await expect(composer.locator('textarea')).toBeFocused()
    await page.keyboard.type('Wrong place')
    await addComment.click()
    const target = await pointIn(capture, 0.8, 0.3)
    await page.mouse.click(...target)
    await expectTipAt(page.locator('.deck-comment-pin--pending'), async () => target)
    await expect(composer.locator('textarea')).toBeFocused()

    await sidebar.getByRole('button', { name: 'Close' }).first().click()
    await expect(sidebar).toHaveCount(0)
    await toggleComments(page)
    await expect(composer.locator('textarea')).toHaveValue('Wrong place')
    await expect(field).toHaveValue('Looking at the slide first')

    await composer.getByRole('button', { name: 'Post' }).click()
    await expect(composer).toHaveCount(0)
    await expect(threads).toHaveCount(2)
    await field.press('Escape')
    await expect(field).toHaveCount(0)
  })

  test('the list follows what others write, and says when it cannot be read or when the page is out of date', async ({ page }) => {
    await seedComment(page, slug, { slideIndexH: 0, body: 'First comment' })
    const studio = await page.context().newPage()
    await gotoHydrated(studio, `http://${SERVERS.first.host}/`)

    const list = `**/api/presentations/${slug}/comments`
    await page.route(list, route => route.abort())
    await openDeck(page, `/slides/${slug}`)
    await toggleComments(page)
    const { sidebar, threads } = commentsOf(page)
    await expect(sidebar.getByRole('alert')).toContainText('Comments could not be loaded.')
    await expect(sidebar).not.toContainText('No open comments')
    await expect(sidebar.getByRole('button', { name: /^Open/ })).toHaveText('Open')
    await page.unroute(list)
    await sidebar.getByRole('button', { name: 'Retry' }).press('Enter')
    await expect(threads).toHaveText([/First comment/])
    await expect(sidebar).toBeFocused()
    await expect(sidebar.getByRole('alert')).toHaveCount(0)

    await seedComment(studio, slug, { slideIndexH: 0, body: 'Second comment' })
    await sidebar.getByRole('button', { name: 'Close' }).click()
    await toggleComments(page)
    await expect(threads).toHaveText([/First comment/, /Second comment/])

    // The instance records the reply, and its answer is lost.
    await page.route('**/replies', async (route) => {
      await route.fetch()
      await route.abort()
    })
    await threads.first().getByRole('button', { name: 'Reply' }).click()
    await threads.first().getByRole('textbox').fill('Only once')
    await threads.first().getByRole('button', { name: 'Reply', exact: true }).click()
    await expect(threads.first().getByRole('textbox')).toHaveCount(0)
    await expect(threads.first().getByText('Only once')).toHaveCount(1)
    await expect(sidebar.getByRole('alert')).toHaveCount(0)

    // Coming back to the tab reads the list again.
    await republishDeck(studio, slug, sampleDeck().replace('Pile verticale', 'Pile'))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    const newer = page.locator('[data-comment-newer-version]')
    await expect(newer).toBeVisible()
    await newer.getByRole('button', { name: 'Reload' }).click()
    await expect(page.locator('.reveal.ready')).toHaveCount(1)
    await toggleComments(page)
    await expect(threads).toHaveCount(2)
    await expect(newer).toHaveCount(0)
  })

  test('after a republication with another capture, a comment loses its pin and links to the capture it was written on', async ({ page }) => {
    const { threads, pin } = commentsOf(page)
    await seedComment(page, slug, captureComment(0.35, 0.45, 'Check spacing'))
    await republishDeck(page, slug, sampleDeck('/images/placeholder-dark.svg'))
    await openDeck(page, `/slides/${slug}#/1`)
    await toggleComments(page)
    await expect(threads).toContainText('v1')
    await expect(threads).toContainText('Capture changed since this comment')
    const original = threads.getByRole('link', { name: 'View original capture' })
    await expect(original).toHaveAttribute('href', '/images/placeholder.svg')
    await expect(original).toHaveAttribute('target', '_blank')
    await expect(pin).toHaveCount(0)
  })
})

for (const [view, search] of [['the draft', '?draft'], ['the print view', '?print-pdf'], ['a frame of the speaker view', '?receiver']] as const) {
  test(`an account that may read the comments of a deck sees none in ${view}`, async ({ page }) => {
    const slug = `e2e-comments-view-${randomBytes(4).toString('hex')}`
    const layer = page.locator('.deck-comment-layer')
    const command = page.getByRole('button', { name: 'Comments' })
    await signInAsOwner(page)
    await createPublishedDeck(page, `http://${SERVERS.first.host}`, slug)
    await openDeck(page, `/slides/${slug}`)
    await expect(layer).toHaveCount(1)
    await expect(command).toHaveCount(1)

    await page.goto(`/slides/${slug}${search}`)
    await expect(page.locator('.reveal.ready')).toHaveCount(1)
    await expect(layer).toHaveCount(0)
    await expect(command).toHaveCount(0)
    await page.keyboard.press('c')
    await expect(page.locator('.deck-comment-sidebar')).toHaveCount(0)
  })
}

test('places a pin on an enlargeable capture, on the slide and in the lightbox', async ({ page }) => {
  const slug = `e2e-lightbox-comments-${randomBytes(4).toString('hex')}`
  await signInAsOwner(page)
  await createPublishedDeck(page, `http://${SERVERS.first.host}`, slug)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDeck(page, `/slides/${slug}#/1`)

  const { sidebar, composer, addComment, banner, capture, enlarged } = commentsOf(page)

  // Outside the placement mode, sidebar closed then open, the capture opens in the lightbox.
  await expect(capture).toHaveCSS('cursor', 'zoom-in')
  await capture.click()
  await expect(enlarged).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('c')
  await expect(sidebar).toBeVisible()
  await expect(capture).toHaveCSS('cursor', 'zoom-in')

  // In the placement mode, the capture shows the cursor of the slide and takes the pin.
  await addComment.click()
  await expect(capture).toHaveCSS('cursor', 'crosshair')
  await page.mouse.click(...await pointIn(capture, 0.4, 0.4))
  await expect(enlarged).toHaveCount(0)
  await expect(composer).toContainText('Capture principale · Capture principale')
  await composer.getByRole('button', { name: 'Cancel' }).click()

  // The lightbox takes the pin on the same capture, under the banner of the placement mode.
  await capture.click()
  await expect(enlarged).toBeVisible()
  await addComment.click()
  await expect(enlarged).toHaveCSS('cursor', 'crosshair')
  await banner.getByRole('button', { name: 'Without pin' }).click({ trial: true })
  // The lightbox scales its image up as it opens.
  await page.locator('.r-overlay').evaluate(overlay => Promise.all(overlay.getAnimations({ subtree: true }).map(animation => animation.finished)))
  await page.mouse.click(...await pointIn(enlarged, 0.55, 0.45))
  await expect(composer).toContainText('Capture principale · Capture principale')
  await expect(page.locator('.deck-comment-lightbox-layer .deck-comment-pin--pending')).toBeVisible()
  await composer.locator('textarea').fill('Placed on the enlarged capture')
  await composer.getByRole('button', { name: 'Post' }).click()
  await expect(page.locator('[data-comment-lightbox-pin]')).toBeVisible()
  await expect(page.locator('[data-comment-pin]')).toHaveCount(0)
  const [x, y] = await tipIn(enlarged, '[data-comment-lightbox-pin]', 'scale-down')

  // The pin holds the same point of the image on the slide, and in a lightbox that has just opened.
  await page.locator('.r-overlay-close').click()
  await expect(page.locator('[data-comment-pin]')).toBeVisible()
  const onSlide = await tipIn(capture, '[data-comment-pin]', 'contain')
  expect(onSlide[0]).toBeCloseTo(x!, 1)
  expect(onSlide[1]).toBeCloseTo(y!, 1)
  await capture.click()
  await expect(async () => {
    const reopened = await tipIn(enlarged, '[data-comment-lightbox-pin]', 'scale-down')
    expect(Math.abs(reopened[0]! - x!)).toBeLessThan(0.005)
    expect(Math.abs(reopened[1]! - y!)).toBeLessThan(0.005)
  }).toPass({ timeout: 5000 })

  // While a pin is placed, a click beside the enlarged image keeps the lightbox open, and its close button closes it.
  await addComment.click()
  await page.mouse.click(...await pointIn(enlarged, 0.5, 0.99))
  await expect(enlarged).toBeVisible()
  await page.locator('.r-overlay-header').click({ position: { x: 40, y: 8 } })
  await expect(enlarged).toBeVisible()
  await expect(composer).toHaveCount(0)
  await page.locator('.r-overlay-close').click()
  await expect(enlarged).toHaveCount(0)
  await expect(composer).toHaveCount(0)
  await expect(banner).toBeVisible()
  await page.keyboard.press('Escape')

  // On a window the sidebar covers, it comes over the lightbox with the composer, which the pin opens.
  await page.setViewportSize({ width: 700, height: 900 })
  await sidebar.getByRole('button', { name: 'Close' }).first().click()
  await capture.click()
  await expect(enlarged).toBeVisible()
  await page.keyboard.press('c')
  await addComment.click()
  await expect(sidebar).toBeHidden()
  await page.mouse.click(...await pointIn(enlarged, 0.5, 0.5))
  await composer.getByRole('button', { name: 'Cancel' }).click()

  // The banner of the draft leaves the close button of the lightbox within reach, in the scroll view of a phone too.
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/slides/${slug}?draft#/1`)
    await page.reload()
    await expect(page.locator('.reveal.ready')).toHaveCount(1)
    await expect(page.locator('.deck-veil')).toBeHidden()
    await capture.click()
    await page.locator('.r-overlay-close').click()
    await expect(enlarged).toHaveCount(0)
  }
})

test('every command of a deck of a family stays within reach on a narrow window, and beside the comments', async ({ page }) => {
  const family = `Commands ${randomBytes(4).toString('hex')}`
  // The last label has the longest length a label may have.
  const labels = ['Version courte', 'Version complète', 'Version longue pour le comité de pilotag']
  const slugs = labels.map((_, index) => `e2e-commands-${index}-${randomBytes(4).toString('hex')}`)
  await signInAsOwner(page)
  for (const [index, slug] of slugs.entries()) {
    await createPublishedDeck(page, `http://${SERVERS.first.host}`, slug)
    const filed = await page.evaluate(({ slug, meta }) => fetch(`/api/admin/decks/${slug}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(meta),
    }).then(response => response.status), { slug, meta: { family, variantLabel: labels[index] } })
    expect(filed).toBe(200)
  }

  const bar = page.locator('.deck-controls')
  const expectWithinReach = async (count: number) => {
    // The bar has its rows once it is unfolded.
    await expect(bar).toHaveClass(/\bis-settled\b/)
    const commands = bar.locator('.deck-control:visible')
    await expect(commands).toHaveCount(count)
    for (const command of await commands.all()) {
      await expect(command).toBeInViewport({ ratio: 1 })
      await command.click({ trial: true })
    }
    // The tooltip of a command that starts a row, or ends one, keeps its whole text.
    for (const name of ['Copier le lien de cette diapositive', 'Imprimer ou exporter en PDF']) {
      const command = bar.locator(`.deck-control[aria-label="${name}"]`)
      await command.hover()
      await expect(command.locator('.deck-control__tip')).toHaveCSS('opacity', '1')
      await expect(command.locator('.deck-control__tip')).toBeInViewport({ ratio: 1 })
    }
  }
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/slides/${slugs[0]}`)
    await expect(page.locator('.deck-veil')).toBeHidden()
    // Folded, the bar is as wide as its button.
    expect((await bar.boundingBox())!.width).toBeLessThan(60)
    await page.locator('.deck-controls__toggle').click()
    // Two other variants, and eight commands.
    await expectWithinReach(10)
  }

  await page.setViewportSize({ width: 768, height: 844 })
  await page.keyboard.press('c')
  await expect(page.locator('.deck-comment-sidebar')).toBeVisible()
  await bar.hover()
  // The speaker view comes with this width.
  await expectWithinReach(11)
})

test('in the scroll view, places a pin on an enlarged capture of another slide than the current one', async ({ page }) => {
  const slug = `e2e-scroll-comments-${randomBytes(4).toString('hex')}`
  const slide = (title: string) => `## ${title}\n\n:layout{screen}\n\n::StoryFrame{src="/images/placeholder.svg" type="image" fit="contain" ratio="1000/520" lightbox label="${title}"}\n::\n`
  await signInAsOwner(page)
  await createPublishedDeck(page, `http://${SERVERS.first.host}`, slug, `---\ntitle: Captures\nstatus: public\ntheme: dsfr\nsyntax:\n  split: heading\n---\n\n# Captures\n\n${['Un', 'Deux', 'Trois'].map(slide).join('\n')}`)
  await page.setViewportSize({ width: 390, height: 844 })
  await openDeck(page, `/slides/${slug}`)

  const other = page.locator('.reveal .slides section:not(.present)#deux img')
  await other.scrollIntoViewIfNeeded()
  await other.click()
  const enlarged = page.locator('.r-overlay img')
  await expect(enlarged).toBeVisible()
  const sidebar = page.locator('.deck-comment-sidebar')
  await page.locator('.deck-comment-lightbox-layer').getByRole('button', { name: 'Add comment' }).click()
  const box = (await enlarged.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(sidebar.locator('[data-comment-composer]')).toContainText('Deux · Deux')
})

test('editor posts comments on deck origin without studio session cookie and owner moderates the thread', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Origin separation and moderation are verified on Chromium.')
  const slug = `e2e-origin-comments-${randomBytes(4).toString('hex')}`

  const editorContext = await browser.newContext()
  const editorPage = await editorContext.newPage()
  await signInAsEditor(editorPage)
  await createPublishedDeck(editorPage, STUDIO, slug)

  await editorPage.goto(`${STUDIO}/slides/${slug}`)
  await expect(editorPage).toHaveURL(`${DECKS}/slides/${slug}`)
  await expect(editorPage.locator('.reveal.ready')).toHaveCount(1)
  await expect(editorPage.locator('.deck-veil')).toBeHidden()

  await editorPage.locator('.deck-controls').hover()
  await editorPage.getByRole('button', { name: 'Comments' }).click()
  const editorSidebar = editorPage.locator('.deck-comment-sidebar')
  await expect(editorSidebar).toBeVisible()
  await editorSidebar.getByRole('button', { name: 'Comment on this slide' }).click()
  await editorSidebar.locator('[data-comment-composer] textarea').fill('Comment from deck origin')
  await editorSidebar.locator('[data-comment-composer]').getByRole('button', { name: 'Post' }).click()
  await expect(editorSidebar).toContainText('Comment from deck origin')

  const deckCookies = (await editorContext.cookies(DECKS)).map(cookie => cookie.name)
  expect(deckCookies).not.toContain('nuxt-session')
  await editorContext.close()

  // Owner signs in on the studio, opens the deck on DECKS, and moderates (deletes) the editor's thread.
  const ownerContext = await browser.newContext()
  const ownerPage = await ownerContext.newPage()
  await signInAsOwner(ownerPage, STUDIO)

  await ownerPage.goto(`${STUDIO}/slides/${slug}`)
  await expect(ownerPage).toHaveURL(`${DECKS}/slides/${slug}`)
  await expect(ownerPage.locator('.reveal.ready')).toHaveCount(1)
  await ownerPage.locator('.deck-controls').hover()
  await ownerPage.getByRole('button', { name: 'Comments' }).click()
  const ownerSidebar = ownerPage.locator('.deck-comment-sidebar')
  await expect(ownerSidebar).toContainText('Comment from deck origin')
  const ownerCard = ownerSidebar.locator('[data-comment-thread]').first()
  await ownerCard.getByRole('button', { name: 'More actions' }).click()
  await ownerPage.getByRole('menuitem', { name: 'Delete' }).click()
  await ownerCard.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(ownerSidebar).not.toContainText('Comment from deck origin')
  await ownerContext.close()
})
