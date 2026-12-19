import type { Page } from '@playwright/test'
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

test('anonymous visitor sees no comments control on a public deck', async ({ page }) => {
  await page.goto('/slides/composants')
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.locator('.deck-veil')).toBeHidden()

  await page.locator('.deck-controls').hover()
  await expect(page.getByRole('button', { name: 'Comments' })).toHaveCount(0)
  await expect(page.locator('.deck-comment-sidebar')).toHaveCount(0)
})

test('pins on slide, contain/cover images, vertical stack, overview, lightbox, scrollView, republication and replies', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Geometry and full interaction flow run on Chromium.')
  const slug = `e2e-comments-${randomBytes(4).toString('hex')}`
  await signInAsOwner(page)
  await createPublishedDeck(page, `http://${SERVERS.first.host}`, slug)

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/slides/${slug}#/1`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.locator('.deck-veil')).toBeHidden()

  // Open comments sidebar via the deck controls button.
  await page.locator('.deck-controls').hover()
  await page.getByRole('button', { name: 'Comments' }).click()
  const sidebar = page.locator('.deck-comment-sidebar')
  await expect(sidebar).toBeVisible()

  // On desktop, the controls bar shifts left of the sidebar without overlapping it.
  const controlsBox = await page.locator('.deck-controls').boundingBox()
  const sidebarBox = await sidebar.boundingBox()
  expect(controlsBox).not.toBeNull()
  expect(sidebarBox).not.toBeNull()
  expect(controlsBox!.x + controlsBox!.width).toBeLessThanOrEqual(sidebarBox!.x)

  // Enter comment placement mode and click the StoryFrame image at (0.35, 0.45); lightbox must not open.
  await sidebar.locator('header').getByRole('button', { name: 'Add comment', exact: true }).click()
  const image = page.locator('.reveal .slides section#capture-principale .story-frame__media[data-story-frame-kind="image"] img')
  await expect(image).toBeVisible()
  const imgBox = await image.boundingBox()
  expect(imgBox).not.toBeNull()
  await page.mouse.click(imgBox!.x + imgBox!.width * 0.35, imgBox!.y + imgBox!.height * 0.45)
  await expect(page.locator('.r-overlay')).toHaveCount(0)

  // Post a thread containing raw HTML and verify plain-text rendering.
  const rawHtmlBody = 'Check spacing <img src=x onerror=alert(1)>'
  const composer = sidebar.locator('[data-comment-composer]')
  await expect(composer).toBeVisible()
  await composer.locator('textarea').fill(rawHtmlBody)
  await composer.getByRole('button', { name: 'Post' }).click()

  const threadCard = sidebar.locator('[data-comment-thread]').first()
  await expect(threadCard).toContainText(rawHtmlBody)
  await expect(threadCard.locator('p img')).toHaveCount(0)

  // Verify exact relative pin tip position stays stable across 1440px, 960px and sidebar toggle.
  const pin = page.locator('[data-comment-pin]').first()
  await expect(pin).toBeVisible()
  async function pinTipRelativeToImage() {
    const currentImg = await image.boundingBox()
    const currentPin = await pin.boundingBox()
    expect(currentImg).not.toBeNull()
    expect(currentPin).not.toBeNull()
    const tipX = currentPin!.x + currentPin!.width / 2
    const tipY = currentPin!.y + currentPin!.height
    return {
      rx: (tipX - currentImg!.x) / currentImg!.width,
      ry: (tipY - currentImg!.y) / currentImg!.height,
    }
  }
  const initialPos = await pinTipRelativeToImage()
  await page.setViewportSize({ width: 960, height: 700 })
  await page.waitForTimeout(200)
  const resizedPos = await pinTipRelativeToImage()
  expect(Math.abs(resizedPos.rx - initialPos.rx)).toBeLessThan(0.03)
  expect(Math.abs(resizedPos.ry - initialPos.ry)).toBeLessThan(0.03)

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(200)
  // Close and reopen sidebar, verifying pin stays stable.
  await sidebar.getByRole('button', { name: 'Close' }).first().click()
  await expect(sidebar).toHaveCount(0)
  await page.locator('.deck-controls').hover()
  await page.getByRole('button', { name: 'Comments' }).click()
  await expect(pin).toBeVisible()
  const reopenedPos = await pinTipRelativeToImage()
  expect(Math.abs(reopenedPos.rx - initialPos.rx)).toBeLessThan(0.03)
  expect(Math.abs(reopenedPos.ry - initialPos.ry)).toBeLessThan(0.03)

  // Slide transition settles cleanly: pins stay hidden mid-transition and never jump after appearing.
  await page.locator('.reveal').click({ position: { x: 10, y: 10 } })
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('[data-comment-pin]')).toHaveCount(0)
  await page.waitForTimeout(950)
  const transitionReport = await page.evaluate(async () => {
    const samples: { t: number, count: number, left?: number, top?: number }[] = []
    const start = performance.now()
    document.querySelector<HTMLButtonElement>('.reveal .controls .navigate-right')?.click()
    await new Promise<void>((resolve) => {
      function tick() {
        const now = performance.now() - start
        const el = document.querySelector<HTMLElement>('[data-comment-pin]')
        if (el) {
          const rect = el.getBoundingClientRect()
          samples.push({ t: now, count: 1, left: rect.left, top: rect.top })
        }
        else {
          samples.push({ t: now, count: 0 })
        }
        if (now >= 1350)
          resolve()
        else
          requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const visible = samples.filter(s => s.count > 0)
    const hiddenMidTransition = samples.some(s => s.t >= 200 && s.t <= 500 && s.count === 0)
    const first = visible[0]
    const maxDrift = first
      ? Math.max(...visible.map(s => Math.hypot((s.left ?? 0) - (first.left ?? 0), (s.top ?? 0) - (first.top ?? 0))))
      : Infinity
    return { visibleCount: visible.length, hiddenMidTransition, maxDrift }
  })
  expect(transitionReport.hiddenMidTransition).toBe(true)
  expect(transitionReport.visibleCount).toBeGreaterThan(0)
  expect(transitionReport.maxDrift).toBeLessThan(1.5)

  // Drag the pin to a new position on the image and verify persistence across reload.
  const currentImgBox = await image.boundingBox()
  const currentPinBox = await pin.boundingBox()
  expect(currentImgBox).not.toBeNull()
  expect(currentPinBox).not.toBeNull()
  const grabX = currentPinBox!.x + currentPinBox!.width / 2
  const grabY = currentPinBox!.y + currentPinBox!.height / 2
  const tipOffsetY = (currentPinBox!.y + currentPinBox!.height) - grabY
  const targetTipX = currentImgBox!.x + currentImgBox!.width * 0.68
  const targetTipY = currentImgBox!.y + currentImgBox!.height * 0.3
  const movePromise = page.waitForResponse(res => res.url().includes('/comments/') && res.request().method() === 'PATCH')
  await page.mouse.move(grabX, grabY)
  await page.mouse.down()
  await page.mouse.move(targetTipX, targetTipY - tipOffsetY, { steps: 10 })
  await page.mouse.up()
  expect((await movePromise).ok()).toBe(true)
  const movedPos = await pinTipRelativeToImage()
  expect(Math.abs(movedPos.rx - 0.68)).toBeLessThan(0.04)
  expect(Math.abs(movedPos.ry - 0.3)).toBeLessThan(0.04)

  // Dragging outside the slide snaps the pin back without moving it.
  const movedPinBox = await pin.boundingBox()
  expect(movedPinBox).not.toBeNull()
  await page.mouse.move(movedPinBox!.x + movedPinBox!.width / 2, movedPinBox!.y + movedPinBox!.height / 2)
  await page.mouse.down()
  await page.mouse.move(4, 4, { steps: 6 })
  await page.mouse.up()
  const snappedBackPos = await pinTipRelativeToImage()
  expect(Math.abs(snappedBackPos.rx - movedPos.rx)).toBeLessThan(0.02)
  expect(Math.abs(snappedBackPos.ry - movedPos.ry)).toBeLessThan(0.02)

  // Overview mode hides pins and restores them on exit.
  await page.locator('.reveal').click({ position: { x: 10, y: 10 } })
  await page.keyboard.press('o')
  await expect(page.locator('.reveal.overview')).toHaveCount(1)
  await expect(page.locator('[data-comment-pin]')).toHaveCount(0)
  await page.keyboard.press('o')
  await expect(page.locator('.reveal.overview')).toHaveCount(0)
  await expect(pin).toBeVisible()

  // Open Reveal lightbox and verify the pin projects onto the enlarged image.
  await image.click()
  await expect(page.locator('.r-overlay img')).toBeVisible()
  await expect(page.locator('[data-comment-lightbox-pin]').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.r-overlay')).toHaveCount(0)

  // Pin directly on the slide canvas outside the StoryFrame, after verifying Without pin in the banner.
  await sidebar.locator('header').getByRole('button', { name: 'Add comment', exact: true }).click()
  await expect(page.locator('.deck-comment-pin-banner').getByRole('button', { name: 'Without pin' })).toBeVisible()
  const headingBox = await page.locator('.reveal .slides section.present h2').boundingBox()
  expect(headingBox).not.toBeNull()
  await page.mouse.click(headingBox!.x + 20, headingBox!.y + headingBox!.height / 2)
  await composer.locator('textarea').fill('Slide-level heading note')
  await composer.getByRole('button', { name: 'Post' }).click()
  await expect(page.locator('[data-comment-pin]')).toHaveCount(2)

  // Reply, edit and delete via the message actions menu, then reply-and-resolve and reopen.
  await threadCard.getByRole('button', { name: 'Reply' }).click()
  await threadCard.locator('textarea').fill('First reply')
  await threadCard.getByRole('button', { name: 'Reply', exact: true }).click()
  await expect(threadCard).toContainText('First reply')

  const replyItem = threadCard.locator('ol > li').nth(1)
  await replyItem.hover()
  await replyItem.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await threadCard.locator('textarea').fill('Updated reply')
  await threadCard.getByRole('button', { name: 'Save' }).click()
  await expect(threadCard).toContainText('Updated reply')

  await replyItem.hover()
  await replyItem.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await replyItem.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(threadCard).not.toContainText('Updated reply')
  await expect(threadCard).toContainText(rawHtmlBody)

  await threadCard.getByRole('button', { name: 'Reply' }).click()
  await threadCard.locator('textarea').fill('Fixed spacing, closing now')
  await threadCard.getByRole('button', { name: 'Reply and resolve' }).click()
  await sidebar.getByRole('tab', { name: /Resolved/ }).click()
  const resolvedCard = sidebar.locator('[data-comment-thread]').first()
  await expect(resolvedCard).toContainText('Fixed spacing, closing now')
  await resolvedCard.getByRole('button', { name: 'Reopen' }).click()
  await sidebar.getByRole('tab', { name: /Open/ }).click()

  // Navigate to vertical stack v=0 (iframe StoryFrame) and post a whole-frame comment without spatial pin.
  await page.goto(`/slides/${slug}#/2/0`)
  const iframeFrame = page.locator('.reveal .slides section.present .story-frame__media[data-story-frame-kind="iframe"]')
  await expect(iframeFrame).toBeVisible()
  await page.waitForTimeout(450)
  await sidebar.locator('header').getByRole('button', { name: 'Add comment', exact: true }).click()
  const iframeBox = await iframeFrame.boundingBox()
  expect(iframeBox).not.toBeNull()
  await page.mouse.click(iframeBox!.x + iframeBox!.width * 0.5, iframeBox!.y + iframeBox!.height * 0.5)
  await expect(sidebar.locator('[data-comment-composer]')).toContainText('Story interactive')
  await sidebar.locator('[data-comment-composer] textarea').fill('Check interactive focus state')
  await sidebar.locator('[data-comment-composer]').getByRole('button', { name: 'Post' }).click()
  await expect(sidebar).toContainText('Check interactive focus state')
  await expect(page.locator('[data-comment-pin]')).toHaveCount(0)

  // Navigate to vertical stack v=1 (fit="cover" image without lightbox attr) and seed a clipped pin at xRatio=0.05.
  await page.evaluate(async (slug) => {
    const res = await fetch(`/api/presentations/${encodeURIComponent(slug)}/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        slideIndexH: 2,
        slideIndexV: 1,
        slideSlug: 'capture-rognee',
        slideTitle: 'Capture rognée',
        frameIndex: 0,
        frameKind: 'image',
        frameSrc: '/images/placeholder.svg',
        frameLabel: 'Capture cover',
        xRatio: 0.05,
        yRatio: 0.5,
        body: 'Clipped edge detail',
      }),
    })
    if (!res.ok)
      throw new Error(`seed clipped pin failed: ${res.status}`)
  }, slug)

  await page.goto(`/slides/${slug}#/2/1`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  // Reveal writes the id of the slide in the address, which the reload reads.
  await expect(page).toHaveURL(/#\/pile-verticale$/)
  await page.reload()
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await page.locator('.deck-controls').hover()
  await page.getByRole('button', { name: 'Comments' }).click()
  await expect(sidebar).toContainText('Outside cropped frame')
  await expect(page.locator('[data-comment-pin]')).toHaveCount(0)
  await sidebar.getByRole('button', { name: 'Open fullscreen' }).click()
  await expect(page.locator('.r-overlay img')).toBeVisible()
  await expect(page.locator('[data-comment-lightbox-pin]').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.r-overlay')).toHaveCount(0)

  // Mobile 390px scrollView: image pin on slide 1 stays attached, and tapping Pin hides the drawer so the user can pin.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/slides/${slug}#/1`)
  await page.reload()
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.locator('.deck-veil')).toBeHidden()
  await page.locator('.deck-controls__toggle').click()
  await page.getByRole('button', { name: 'Comments' }).click()
  await expect(sidebar).toBeVisible()
  const mobileSidebarBox = await sidebar.boundingBox()
  expect(mobileSidebarBox).not.toBeNull()
  expect(mobileSidebarBox!.width).toBeGreaterThanOrEqual(380)

  await sidebar.locator('header').getByRole('button', { name: 'Add comment', exact: true }).click()
  await expect(sidebar).toBeHidden()
  await expect(page.locator('.scroll-page').first()).toBeVisible()
  await expect(page.locator('.deck-comment-pin-banner')).toBeVisible()
  await expect(pin).toBeVisible()
  await page.waitForTimeout(200)
  const mobilePos = await pinTipRelativeToImage()
  expect(Math.abs(mobilePos.rx - movedPos.rx)).toBeLessThan(0.04)
  expect(Math.abs(mobilePos.ry - movedPos.ry)).toBeLessThan(0.04)
  await page.locator('.deck-comment-pin-banner').getByRole('button', { name: 'Cancel' }).click()
  await expect(sidebar).toBeVisible()
  await sidebar.getByRole('button', { name: 'Close' }).first().click()
  await expect(sidebar).toHaveCount(0)

  // Republish with a new capture on slide 1 -> old pins detach with v1 badge and safe original capture link.
  await page.setViewportSize({ width: 1440, height: 900 })
  await republishDeck(page, slug, sampleDeck('/images/placeholder-dark.svg'))
  await page.goto(`/slides/${slug}#/1`)
  await page.reload()
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await page.locator('.deck-controls').hover()
  await page.getByRole('button', { name: 'Comments' }).click()
  await expect(page.locator('[data-comment-pin]')).toHaveCount(0)
  const detachedCard = sidebar.locator('[data-comment-thread]').filter({ hasText: rawHtmlBody })
  await expect(detachedCard).toContainText('v1')
  await expect(detachedCard).toContainText('Capture changed since this comment')
  const originalLink = detachedCard.getByRole('link', { name: 'View original capture' })
  await expect(originalLink).toHaveAttribute('href', '/images/placeholder.svg')
  await expect(originalLink).toHaveAttribute('target', '_blank')

  // Comments UI stays absent in ?draft and ?print-pdf views.
  await page.goto(`/slides/${slug}?draft`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await page.locator('.deck-controls').hover()
  await expect(page.getByRole('button', { name: 'Comments' })).toHaveCount(0)

  await page.goto(`/slides/${slug}?print-pdf`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.locator('.deck-comment-sidebar')).toHaveCount(0)
  await expect(page.locator('.deck-comment-layer')).toHaveCount(0)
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
