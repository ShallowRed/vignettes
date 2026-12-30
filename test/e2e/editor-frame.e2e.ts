import type { Browser, Page, WebSocketRoute } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { dragFile, recordDrags } from './fixtures/file-drag.ts'
import { PIXEL } from './fixtures/pixel.ts'
import { createDeck, DECKS, editorFrame, expectEditorLoaded, gotoEditor, signInAsOwner, STUDIO } from './fixtures/servers.ts'

// The frame that shows the editor on the edit page: what it may reach, what the
// two pages tell each other, and the bar that the edit page draws above it.

const DECK = '---\ntitle: Bilan\n---\n\n# Bilan\n\nBonjour\n\n---\n\n## Suite\n\n::Fragments\n- Un\n- Deux\n::\n'

const editorOf = (page: Page) => page.frames().find(frame => new URL(frame.url()).pathname === '/editor-frame')!
const lineOf = (page: Page, text: string) => editorFrame(page).locator('.cm-line', { hasText: text })
const barOf = (page: Page) => page.getByRole('toolbar', { name: 'Preview controls' })
const publishOf = (page: Page) => barOf(page).getByRole('button', { name: 'Publish', exact: true })

/** Types at the end of the line that holds `text`. */
async function typeAfter(page: Page, text: string, typed: string) {
  await lineOf(page, text).click()
  await page.keyboard.press('End')
  await page.keyboard.type(typed)
}

/** The draft as the server holds it, read with the session of the page. */
function draftOf(page: Page, slug: string): Promise<string> {
  return page.request.get(`${STUDIO}/api/presentations/${slug}?draft`).then(response => response.json()).then(deck => deck.content)
}

/** The edit page of a deck of the persona `editor`, open for the owner of the seed. */
async function openForOwner(browser: Browser, slug: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await signInAsOwner(page, STUDIO)
  await gotoEditor(page, `/edit/${slug}`)
  return page
}

/** Holds the connections of the shared draft, which the test cuts then lets through again. */
async function holdConnections(page: Page) {
  let cut = false
  const open = new Set<{ page: WebSocketRoute, server: WebSocketRoute }>()
  await page.routeWebSocket(/\/collab/, (route) => {
    if (cut)
      return route.close()
    open.add({ page: route, server: route.connectToServer() })
  })
  return {
    async cut() {
      cut = true
      for (const { page, server } of open)
        await Promise.all([page.close(), server.close()])
      open.clear()
    },
    restore: () => {
      cut = false
    },
  }
}

/** Loads the frame again, and waits until its earlier page has left. */
async function reloadFrame(page: Page) {
  const left = page.waitForEvent('framenavigated')
  await page.locator('iframe').evaluate((frame: HTMLIFrameElement, address) => {
    frame.src = address
  }, `${DECKS}/editor-frame`)
  await left
}

test('the frame of the editor asks the deck origin alone, without a session, and for nothing that a space holds', async ({ page }) => {
  const slug = await createDeck(page, 'demandes', DECK)
  const asked: string[] = []
  page.on('request', (request) => {
    if (!request.isNavigationRequest() && request.frame() !== page.mainFrame() && request.url().startsWith('http'))
      asked.push(request.url().replace(DECKS, ''))
  })
  await gotoEditor(page, `/edit/${slug}`)
  await typeAfter(page, 'Bonjour', ' à tous')
  await expect(editorFrame(page).locator('.reveal section.present')).toContainText('Bonjour à tous')
  expect(asked).not.toEqual([])
  expect(asked.filter(path => !/^\/(?:(?:_nuxt|_fonts|_i18n|themes|api\/_nuxt_icon)\/|scaled-frame\.js$)/.test(path))).toEqual([])
  expect((await page.context().cookies(DECKS)).map(({ name }) => name)).not.toContain('nuxt-session')
})

test('a script that runs in the frame reaches neither the studio, nor the session, nor another site', async ({ page }) => {
  const slug = await createDeck(page, 'script', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  const reached = await editorOf(page).evaluate(async ({ studio, slug }) => {
    const outcome = async (run: () => unknown) => {
      try {
        return await run()
      }
      catch {
        return 'refused'
      }
    }
    return {
      studio: await outcome(() => fetch(`${studio}/api/presentations`, { credentials: 'include' }).then(response => response.status)),
      deck: await outcome(() => fetch(`/api/presentations/${slug}`).then(response => response.status)),
      list: await outcome(() => fetch('/api/presentations').then(response => response.status)),
      ticket: await outcome(() => fetch(`/api/presentations/${slug}/edit-ticket`, { method: 'POST' }).then(response => response.status)),
      page: await outcome(() => window.parent.document.title),
      cookie: document.cookie.includes('nuxt-session'),
      tab: await outcome(() => {
        window.top!.location.href = 'https://elsewhere.test/'
        return 'left'
      }),
    }
  }, { studio: STUDIO, slug })
  expect(reached).toEqual({ studio: 'refused', deck: 404, list: 'refused', ticket: 404, page: 'refused', cookie: false, tab: 'refused' })
  expect(page.url()).toBe(`${STUDIO}/edit/${slug}`)

  // A link of the deck cannot bring another site in the place of the editor.
  let elsewhere = 0
  await page.route('https://elsewhere.test/**', (route) => {
    elsewhere++
    return route.fulfill({ contentType: 'text/html', body: 'Elsewhere' })
  })
  const refused = page.waitForEvent('console', message => message.text().includes('frame-src'))
  await editorOf(page).evaluate(() => {
    window.location.href = 'https://elsewhere.test/'
  })
  await refused
  expect(elsewhere).toBe(0)
})

test('the studio does not answer the address of the frame, and no other site may show it', async ({ page }) => {
  expect((await page.request.get(`${STUDIO}/editor-frame`)).status()).toBe(404)
  const answer = await page.request.get(`${DECKS}/editor-frame`)
  expect(answer.status()).toBe(200)
  expect(answer.headers()['content-security-policy']).toContain(`frame-ancestors ${STUDIO};`)
})

test('a text typed in the shared draft reaches the server while the edit page is busy', async ({ playwright, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium alone takes the option that runs the two origins apart.')
  // Two sites run in two processes, which two names under `localhost` share.
  const browser = await playwright.chromium.launch({ args: [`--isolate-origins=${DECKS}`] })
  const page = await browser.newPage({ locale: 'en-US' })
  const slug = await createDeck(page, 'occupee', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  await lineOf(page, 'Bonjour').click()
  // Playwright waits for the page before it speaks to the frame: the change is set beforehand.
  await editorOf(page).evaluate(() => {
    setTimeout(() => {
      const line = [...document.querySelectorAll('.cm-line')].find(line => line.textContent === 'Bonjour')!
      getSelection()!.setPosition(line, line.childNodes.length)
      document.execCommand('insertText', false, ' à tous')
    }, 500)
  })
  let busy = true
  const blocked = page.evaluate(() => {
    const end = performance.now() + 4_000
    while (performance.now() < end);
  }).then(() => busy = false)
  await expect.poll(() => draftOf(page, slug)).toContain('Bonjour à tous')
  expect(busy).toBe(true)
  await blocked
  await page.reload()
  await expect(lineOf(page, 'Bonjour')).toHaveText('Bonjour à tous')
  await browser.close()
})

test('two people write the same draft, see each other, and one learns that the other published', async ({ page, browser }) => {
  const slug = await createDeck(page, 'a-deux', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  const other = await openForOwner(browser, slug)
  await expect(page.getByRole('banner').getByText('CO', { exact: true })).toBeVisible()

  await typeAfter(other, 'Bonjour', ' à tous')
  await expect(lineOf(page, 'Bonjour')).toContainText('Bonjour à tous')
  await expect(lineOf(page, 'Bonjour').locator('.cm-ySelectionInfo')).toHaveText('cli-owner')

  await expect(publishOf(page)).toBeEnabled()
  await publishOf(other).click()
  await expect(other.getByText('Published', { exact: true }).first()).toBeVisible()
  await expect(publishOf(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(publishOf(page).getByRole('tooltip')).toHaveText(/^Visitors (?:see|have seen) this draft/)
  await other.context().close()
})

test('after a cut, the editor joins the shared draft again with another ticket and sends what was typed', async ({ page }) => {
  const slug = await createDeck(page, 'coupure', DECK)
  const connections = await holdConnections(page)
  let tickets = 0
  page.on('request', request => request.url().endsWith('/edit-ticket') && tickets++)
  await gotoEditor(page, `/edit/${slug}`)
  await expect(page.locator('[data-collab-status]')).toHaveAttribute('data-collab-status', 'connected')
  await connections.cut()
  await expect(page.locator('[data-collab-status]')).not.toHaveAttribute('data-collab-status', 'connected')
  await typeAfter(page, 'Bonjour', ' hors ligne')
  connections.restore()
  await expect.poll(() => draftOf(page, slug), { timeout: 20_000 }).toContain('Bonjour hors ligne')
  expect(tickets).toBeGreaterThan(1)
})

test('a frame that loads again brings its text back, and offers to copy the changes that the server may not hold', async ({ page }) => {
  // Chromium alone lets a test read the clipboard: the text that the page copies is kept aside.
  await page.addInitScript(() => {
    navigator.clipboard.writeText = async (text) => {
      document.documentElement.dataset.copied = text
    }
  })
  const slug = await createDeck(page, 'rechargee', DECK)
  const connections = await holdConnections(page)
  await gotoEditor(page, `/edit/${slug}`)
  await typeAfter(page, 'Bonjour', ' à tous')
  await expect.poll(() => draftOf(page, slug)).toContain('Bonjour à tous')
  await reloadFrame(page)
  await expect(lineOf(page, 'Bonjour')).toHaveText('Bonjour à tous')
  await expect(barOf(page)).toBeVisible()
  const kept = page.getByRole('alert').filter({ hasText: 'Your last changes may not be saved' })
  await expect(kept).toHaveCount(0)

  await connections.cut()
  await typeAfter(page, 'Bonjour', ' et plus')
  await expect(editorFrame(page).locator('.reveal section.present')).toContainText('et plus')
  await page.waitForTimeout(500)
  await reloadFrame(page)
  await expect(kept).toBeVisible()
  await kept.getByRole('button', { name: 'Copy these changes' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-copied', /Bonjour à tous et plus/)
})

test('the text of a draft that the server stopped stays to copy once the frame loads again', async ({ page }) => {
  const slug = await createDeck(page, 'arretee', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  await typeAfter(page, 'Bonjour', ' précieux')
  await editorOf(page).evaluate(() => document.execCommand('insertText', false, 'x'.repeat(104_000)))
  await expect(page.getByRole('alert')).toBeVisible()
  await reloadFrame(page)
  await expect(page.getByRole('alert').filter({ hasText: 'Your last changes may not be saved' })).toBeVisible()
})

test('a link of a slide opens in a tab, and the editor stays', async ({ page }) => {
  const slug = await createDeck(page, 'liens', `---\ntitle: Liens\n---\n\n# Liens\n\n[Compte](/account) [Autre](/slides/composants) [Site](${STUDIO}/login) [Suite](#/1)\n\n---\n\n## Suite\n`)
  await gotoEditor(page, `/edit/${slug}`)
  const slide = editorFrame(page).locator('.reveal section.present')
  for (const [name, path] of [['Compte', '/account'], ['Autre', '/slides/composants'], ['Site', '/login']] as const) {
    const opened = page.waitForEvent('popup')
    await slide.getByRole('link', { name }).click()
    const tab = await opened
    await tab.waitForURL(url => url.pathname === path || url.searchParams.get('redirect') === path)
    await tab.close()
  }
  await slide.getByRole('link', { name: 'Suite' }).click()
  await expect(slide.getByRole('heading', { name: 'Suite' })).toBeVisible()
  // What a script of a slide could ask of the router.
  await editorOf(page).evaluate(() => (document.querySelector('#__nuxt') as any).__vue_app__.$nuxt.$router.push('/slides/composants'))
  await expect(lineOf(page, '# Liens')).toBeVisible()
  expect(new URL(editorOf(page).url()).pathname).toBe('/editor-frame')
})

test('in solo, a restored version takes the place of the text, and the next save sends what is typed in it', async ({ page }) => {
  const slug = await createDeck(page, 'restauree', DECK)
  await gotoEditor(page, `/edit/${slug}?solo`)
  await expect(publishOf(page)).toBeEnabled()
  await publishOf(page).click()
  await expect(page.getByText('Published', { exact: true }).first()).toBeVisible()
  await typeAfter(page, 'Bonjour', ' puis autre chose')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Draft saved', { exact: true }).first()).toBeVisible()

  await page.getByRole('button', { name: 'Versions' }).click()
  await page.getByText(/^Version 1\b/).first().click()
  await page.getByRole('button', { name: 'Go back to the live version' }).click()
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(lineOf(page, 'Bonjour')).toHaveText('Bonjour')
  await page.keyboard.press('Escape')
  await typeAfter(page, 'Bonjour', ' restauré')
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => draftOf(page, slug)).toContain('Bonjour restauré\n')
})

test('in solo, a text typed while the draft is saved stays to save, and the page asks before it closes', async ({ page }) => {
  const slug = await createDeck(page, 'pendant', DECK)
  await gotoEditor(page, `/edit/${slug}?solo`)
  const answered = Promise.withResolvers<void>()
  await page.route(`**/api/presentations/${slug}`, async (route) => {
    const response = await route.fetch()
    await answered.promise
    await route.fulfill({ response })
  })
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await typeAfter(page, 'Bonjour', ' un')
  const sent = page.waitForRequest(request => request.method() === 'PUT')
  await page.keyboard.press('ControlOrMeta+s')
  expect((await sent).postDataJSON().raw).toContain('Bonjour un\n')
  await page.keyboard.type(' deux')
  answered.resolve()
  await expect(page.getByText('Draft saved', { exact: true }).first()).toBeVisible()
  await expect(save).toBeEnabled()
  const asked = page.waitForEvent('dialog')
  await page.close({ runBeforeUnload: true })
  expect((await asked).type()).toBe('beforeunload')
  await (await asked).dismiss()
})

test('an image that the space keeps shows in the preview of a private draft, and is no problem of the text', async ({ page }) => {
  await createDeck(page, 'avant-image', DECK)
  const upload = await page.request.post(`${STUDIO}/api/media`, { headers: { origin: STUDIO }, multipart: { file: { name: 'pixel.png', mimeType: 'image/png', buffer: Buffer.from(PIXEL) } } })
  const { src } = await upload.json()
  const slug = await createDeck(page, 'image', `---\ntitle: Image\n---\n\n# Image\n\n![Un point](${src})\n\n![Absente](/media/${'0'.repeat(32)}.png)\n`)
  await gotoEditor(page, `/edit/${slug}`)
  await expect(editorFrame(page).locator('.reveal section.present img[alt="Un point"][src^="blob:"]')).toHaveJSProperty('naturalWidth', 1)
  await expect(editorFrame(page).getByRole('list', { name: 'Problems in the text' }).getByRole('button', { name: 'image not found' })).toHaveText(['Line 9: image not found'])
})

test('the editor may take the whole screen, for a video of a slide', async ({ page }) => {
  const slug = await createDeck(page, 'plein-ecran', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  expect(await editorOf(page).evaluate(() => document.fullscreenEnabled)).toBe(true)
})

test('a click in the text closes the menu of the account', async ({ page }) => {
  const slug = await createDeck(page, 'menu', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  await page.getByRole('banner').getByRole('button', { name: /recette-editeur|Account/ }).click()
  await expect(page.getByRole('menu')).toBeVisible()
  const { x, y } = (await lineOf(page, 'Bonjour').boundingBox())!
  await page.mouse.click(x + 10, y + 10)
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('the keyboard goes from the header to the bar, then into the editor', async ({ page }) => {
  const slug = await createDeck(page, 'clavier', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  await expect(publishOf(page)).toBeEnabled()
  await barOf(page).getByRole('button', { name: 'Follow the slide under the cursor' }).focus()
  await page.keyboard.press('Tab')
  await expect(barOf(page).getByRole('link', { name: 'Preview' })).toBeFocused()
  await publishOf(page).focus()
  await page.keyboard.press('Tab')
  await expect(editorFrame(page).locator(':focus')).toHaveCount(1)
})

// Where the bar is, and when it leaves its place.

test('the bar stays in the corner of the preview at every width, and inside a preview reduced to a quarter', async ({ page }) => {
  const slug = await createDeck(page, 'barre', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  await typeAfter(page, '- Deux', ' et demi')
  await expect(barOf(page).getByRole('button', { name: 'Show the items one by one' })).toBeVisible()
  const place = async () => {
    const [bar, stage] = [(await barOf(page).boundingBox())!, (await editorFrame(page).locator('.editor-stage').boundingBox())!]
    return { right: Math.round(stage.x + stage.width - bar.x - bar.width), top: Math.round(bar.y - stage.y), inside: bar.x >= stage.x }
  }
  for (const width of [1440, 1240, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await expect.poll(place, `${width}`).toEqual({ right: 12, top: 12, inside: true })
  }

  await page.setViewportSize({ width: 1440, height: 800 })
  const edge = (await editorFrame(page).locator('[data-slot="handle"]').boundingBox())!
  await page.mouse.move(edge.x + edge.width / 2, 500)
  await page.mouse.down()
  await page.mouse.move(1400, 500, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await editorFrame(page).locator('.editor-stage').boundingBox())!.width).toBeLessThan(365)
  await expect.poll(place).toEqual({ right: 12, top: 12, inside: true })
})

for (const width of [390, 768]) {
  test(`at ${width} pixels, the bar leaves its place to a panel and to a menu of the editor, and comes back`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    const slug = await createDeck(page, 'recouverte', DECK)
    await gotoEditor(page, `/edit/${slug}`)
    const bar = barOf(page)
    await expect(bar).toBeVisible()
    await editorFrame(page).getByRole('button', { name: 'Help', exact: true }).click()
    await expect(editorFrame(page).getByRole('dialog', { name: 'Help' })).toBeVisible()
    await expect(bar).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(bar).toBeVisible()

    await editorFrame(page).getByRole('button', { name: 'Help', exact: true }).click()
    await expect(bar).toBeHidden()
    await reloadFrame(page)
    await expectEditorLoaded(page)
    await expect(bar).toBeVisible()

    // The menu covers the bar where it has no room elsewhere.
    await editorFrame(page).getByRole('button', { name: 'Insert' }).click()
    const menu = (await editorFrame(page).getByRole('dialog', { name: 'Insert' }).boundingBox())!
    const place = (await bar.evaluate(element => element.getBoundingClientRect().toJSON())) as DOMRect
    const over = menu.x < place.right && menu.x + menu.width > place.left && menu.y < place.bottom && menu.y + menu.height > place.top
    await expect(bar).toBeVisible({ visible: !over })
  })
}

test('“Publish” waits for a moment once the bar comes back or moves', async ({ page }) => {
  const slug = await createDeck(page, 'trop-tot', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  await expect(publishOf(page)).toBeEnabled()
  // Reads the button in the task that shows the bar at another place, or again.
  const firstState = () => page.evaluate(() => new Promise<string | null>((resolve) => {
    const bar = document.querySelector<HTMLElement>('.editor-bar__controls')!
    const button = [...bar.querySelectorAll('button')].at(-1)!
    const place = () => `${getComputedStyle(bar).visibility} ${bar.getBoundingClientRect().left}`
    let before = place()
    let hidden = false
    const look = () => {
      const now = place()
      hidden ||= now.startsWith('hidden')
      if (now !== before && now.startsWith('visible'))
        return setTimeout(() => resolve(`${hidden ? 'back' : 'moved'} ${button.getAttribute('aria-disabled')}`))
      before = now
      requestAnimationFrame(look)
    }
    look()
  }))

  const moved = firstState()
  await page.setViewportSize({ width: 1100, height: 720 })
  expect(await moved).toBe('moved true')
  await expect(publishOf(page)).not.toHaveAttribute('aria-disabled')

  await page.setViewportSize({ width: 390, height: 720 })
  await expect(publishOf(page)).not.toHaveAttribute('aria-disabled')
  await editorFrame(page).getByRole('button', { name: 'Help', exact: true }).click()
  await expect(barOf(page)).toBeHidden()
  const back = firstState()
  await page.keyboard.press('Escape')
  expect(await back).toBe('back true')
  await expect(publishOf(page)).not.toHaveAttribute('aria-disabled')

  // The event that ends a full screen, which a headless browser does not enter.
  await page.evaluate(() => document.dispatchEvent(new Event('fullscreenchange')))
  await expect(publishOf(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(publishOf(page)).not.toHaveAttribute('aria-disabled')
})

test('a problem listed beside the bar takes the click, and moves the caret to its line', async ({ page }) => {
  const slug = await createDeck(page, 'probleme', `${DECK}\n---\n\n## Fin\n\n![Absente](/media/${'0'.repeat(32)}.png)\n`)
  await gotoEditor(page, `/edit/${slug}`)
  await editorFrame(page).getByRole('list', { name: 'Problems in the text' }).getByRole('button', { name: 'image not found' }).click()
  await expect(editorFrame(page).locator('.cm-activeLine')).toContainText('![Absente]')
})

test('a file dropped on the bar or on the header leaves the page in place', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The drag of a file goes through the DevTools of Chromium.')
  const slug = await createDeck(page, 'depot', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  const drags = await recordDrags(page)
  const image = fileURLToPath(new URL('../../public/images/placeholder.svg', import.meta.url))
  for (const zone of [page.getByRole('banner'), barOf(page).getByRole('button', { name: 'Follow the slide under the cursor' })])
    await (await dragFile(page, zone, image)).drop()
  await expect.poll(async () => (await drags()).length).toBeGreaterThanOrEqual(2)
  expect(await drags()).not.toContain(false)
  expect(page.url()).toBe(`${STUDIO}/edit/${slug}`)
})

test('the width of the source pane is kept, a small window leaves it as it is, and a double-click on the edge halves the page', async ({ page }) => {
  const slug = await createDeck(page, 'volet', DECK)
  await page.setViewportSize({ width: 1440, height: 800 })
  await gotoEditor(page, `/edit/${slug}`)
  const share = async () => Math.round((await editorFrame(page).getByRole('region', { name: 'Presentation source' }).boundingBox())!.width / 14.4)
  const edge = editorFrame(page).locator('[data-slot="handle"]')
  const { x } = (await edge.boundingBox())!
  await page.mouse.move(x + 2, 500)
  await page.mouse.down()
  await page.mouse.move(936, 500, { steps: 8 })
  await page.mouse.up()
  await expect.poll(share).toBe(65)

  await page.setViewportSize({ width: 390, height: 800 })
  await page.reload()
  await expectEditorLoaded(page)
  await page.setViewportSize({ width: 1440, height: 800 })
  await page.reload()
  await expectEditorLoaded(page)
  await expect.poll(share).toBe(65)

  await page.mouse.dblclick((await edge.boundingBox())!.x, 500)
  await expect.poll(share).toBe(50)
  await page.reload()
  await expectEditorLoaded(page)
  await expect.poll(share).toBe(50)
})

test('“Preview” opens the draft of a private presentation at the slide under the cursor', async ({ page }) => {
  const slug = await createDeck(page, 'previsualiser', DECK)
  await gotoEditor(page, `/edit/${slug}`)
  await typeAfter(page, '## Suite', ' du bilan')
  await expect.poll(() => draftOf(page, slug)).toContain('Suite du bilan')
  const preview = barOf(page).getByRole('link', { name: 'Preview' })
  await expect(preview).toHaveAttribute('href', `/slides/${slug}?draft#/1/0`)
  const opened = page.waitForEvent('popup')
  await preview.click()
  await expect((await opened).locator('.reveal section.present h2')).toHaveText('Suite du bilan')
})
