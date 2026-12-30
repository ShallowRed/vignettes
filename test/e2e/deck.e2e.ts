import type { Locator, Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { DECK_HIGHLIGHT } from '@vignettes/nuxt/build/highlight'
import { FOCUSING_PAGE, FRAMED_PAGE, serveFramedPage } from './fixtures/framed-page.ts'
import { gotoHydrated } from './fixtures/hydration.ts'
import { editorFrame, openEditor, SERVERS, signInAs, signInAsOwner, STUDIO } from './fixtures/servers.ts'
import { slideDisplays, slideStyles } from './fixtures/slide-styles.ts'
import { wideHasSelectors } from './fixtures/wide-has-selectors.ts'

const DECK = '/slides/composants'
const SCREENS_DECK = '/slides/ecrans'

test('the server-rendered page links the Reveal styles and the theme', async ({ request, browserName }) => {
  test.skip(browserName !== 'chromium', 'The response does not depend on the browser.')
  const html = await (await request.get(DECK)).text()

  expect(html).toMatch(/<link[^>]+href="\/themes\/[^"]+\.css"[^>]*data-deck-theme/)
  const stylesheets = [...html.matchAll(/<link rel="stylesheet" href="(\/_nuxt\/[^"]+\.css)"/g)].map(m => m[1])
  const css = await Promise.all(stylesheets.map(async href => (await request.get(href)).text()))
  expect(css.some(sheet => sheet.includes('.reveal .slides'))).toBe(true)
})

test('the server compresses its scripts and stylesheets for a browser that accepts it', async ({ request, browserName }) => {
  test.skip(browserName !== 'chromium', 'The response does not depend on the browser.')
  const html = await (await request.get(DECK)).text()
  const files = ['js', 'css'].map(type => html.match(new RegExp(`"(/_nuxt/[^"]+\\.${type})"`))![1]!)
  for (const file of files) {
    const plain = await request.get(file, { headers: { 'accept-encoding': 'identity' } })
    expect(plain.headers()['content-encoding']).toBeUndefined()
    for (const encoding of ['br', 'gzip']) {
      const compressed = await request.get(file, { headers: { 'accept-encoding': encoding } })
      expect(compressed.headers()).toMatchObject({ 'content-encoding': encoding, 'content-type': plain.headers()['content-type'], 'cache-control': plain.headers()['cache-control'] })
      expect(compressed.headers().vary).toMatch(/accept-encoding/i)
      expect(await compressed.text()).toBe(await plain.text())
    }
  }
})

test('the server colors the code of a deck and serves no route that colors code', async ({ request, browserName }) => {
  test.skip(browserName !== 'chromium', 'The answers of the server do not depend on the browser.')
  expect(await (await request.get('/slides/composants')).text()).toContain('class="code-key"')
  expect((await request.get('/api/_mdc/highlight?lang=json&code=1&theme=%22github-dark%22')).status()).toBe(404)
})

test('a code block whose language is the name of an inherited property keeps its text, and the next one its colors', async ({ request, browserName }) => {
  test.skip(browserName !== 'chromium', 'The answers of the server do not depend on the browser.')
  const page = await (await request.get('/slides/code-langages')).text()
  // No other fixture deck holds a `bash` block: its language loads after the two names.
  for (const text of ['premier bloc', 'deuxième bloc', 'language-bash shiki'])
    expect(page).toContain(text)
})

test('the build serves the iframe scaler of @vignettes/storybook', async ({ request, browserName }) => {
  test.skip(browserName !== 'chromium', 'The response does not depend on the browser.')
  const response = await request.get('/scaled-frame.js')

  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toMatch(/javascript/)
})

test('the viewer names the arrows of the deck in the language of the interface', async ({ page }) => {
  await page.goto(DECK)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await expect(page.locator('.reveal .controls .navigate-right')).toHaveAttribute('aria-label', 'Next slide')
  await expect(page.locator('.reveal .controls .navigate-left')).toHaveAttribute('aria-label', 'Previous slide')
})

test('F gives the full screen to the whole page, as the command of the bar does', async ({ page }) => {
  await page.goto(DECK)
  await expect(page.locator('.deck-veil')).toBeHidden()
  const fullscreen = () => page.evaluate(() => document.fullscreenElement?.tagName)
  await page.keyboard.press('f')
  await expect.poll(fullscreen).toBe('HTML')
  await page.keyboard.press('f')
  await expect.poll(fullscreen).toBeUndefined()
})

test('the deck lifts its loading veil once Reveal is ready', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(DECK)

  // The veil lifts after 4 seconds without a ready signal, so 3 seconds proves the signal.
  await expect(page.locator('.deck-veil')).toBeHidden({ timeout: 3000 })
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  expect(errors).toEqual([])
})

test('a visitor without a session gets a sign-in command that returns to the current slide', async ({ page }) => {
  await page.goto(`${DECK}#/1`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)

  await expect(page.locator('.deck-control[href^="/login"]'))
    .toHaveAttribute('href', `/login?redirect=${encodeURIComponent(`${DECK}#/1/0`)}`)
})

for (const absent of ['/slides/absent', '/p/absent']) {
  test(`an account changes from ${absent}, a deck it does not find, and the login page keeps its address`, async ({ page }) => {
    const origin = `http://${SERVERS.first.host}`
    await signInAsOwner(page)
    // Signing out ends every session of the account: the test makes one of its own.
    const login = `reader-${randomBytes(3).toString('hex')}`
    const { id } = await (await page.request.post('/api/admin/users/invite', { headers: { origin }, data: { provider: 'github', handle: login } })).json()
    await signInAs(page, { id, login }, origin)

    await gotoHydrated(page, absent)
    await page.getByRole('button', { name: 'switch account' }).click()
    await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === absent)
    await expect(page.getByText('Sign in to manage your presentations')).toBeVisible()
  })
}

test('a deck without `reveal:` takes the slide size of its theme manifest', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The slide size does not depend on the browser.')
  await page.goto(DECK)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  // The size declared by themes/dsfr/theme.json.
  await expect(page.locator('.reveal .slides')).toHaveCSS('width', '1200px')
  await expect(page.locator('.reveal .slides')).toHaveCSS('height', '800px')
})

test('every authoring component renders its own markup', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Component rendering does not depend on the browser.')
  await page.goto(DECK)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  const slides = page.locator('.reveal .slides')

  // A component that does not resolve stays in the page as an element HTML does not know.
  const unresolved = await slides.evaluate(root => [...root.querySelectorAll('*')]
    .filter(element => element instanceof HTMLUnknownElement)
    .map(element => element.localName))
  expect(unresolved).toEqual([])

  const rendered: Record<string, [selector: string, count: number]> = {
    'Quote': ['blockquote.quote', 1],
    'Highlight': ['.highlight', 1],
    'IconInline': ['.inline-icon', 1],
    'Columns': ['.columns', 1],
    'Fragments': ['.fragments .fragment', 2],
    'Notes': ['aside.notes', 1],
    'Image': ['figure.image-figure img', 1],
    'Image caption': ['figure.image-figure figcaption', 1],
    'Iframe': ['.iframe-container iframe', 1],
    'Mermaid': ['.mermaid-container > svg', 1],
    'Scheme and Step': ['.scheme .picto-card', 2],
    'Diagram and Node': ['.diagram .picto-card', 2],
    'Area': ['.diagram-area', 1],
    'Sequence and Actor': ['.sequence .sequence-actor .picto-card', 3],
    'entry of a participant with its first row': ['.sequence .sequence-actor.fragment[data-fragment-index="2"]', 1],
    'Message, State and Remark': ['.sequence .sequence-row', 3],
    'JsonTour and Zone': ['.json-tour .json-tour-zone', 1],
    'Screens and StoryFrame': ['.screens .story-frame', 2],
    'FullScreenImage of the earlier format': ['section.layout-media-behind[data-background-image="/favicon.svg"]', 1],
    'media behind the text': ['section.layout-media-behind.media-veil[data-background-image="/images/placeholder-dark.svg"]', 1],
    'description of a media behind the text': ['[role="img"][aria-label="Image de démonstration"]', 1],
    'pretitle': ['.slide-pretitle', 1],
    'layout': ['.slide-media-pane', 1],
    'quicklink': ['a:has-text("Retour au catalogue")', 1],
    'slide-background': ['section[data-background-image="/images/placeholder.svg"]', 1],
  }
  for (const [name, [selector, count]] of Object.entries(rendered))
    await expect.soft(slides.locator(selector), name).toHaveCount(count)

  await expect.soft(slides.locator('aside.notes'), 'Notes stay out of the slide').toBeHidden()
})

test('the items of a collapsed Fragments take no space before their step', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The layout does not depend on the browser.')
  await page.goto(DECK)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)

  await expect(page.locator('.reveal .fragments--collapse .fragment').first()).toHaveCSS('display', 'none')
})

test('the deck page sends the security headers', async ({ request, browserName }) => {
  test.skip(browserName !== 'chromium', 'The response does not depend on the browser.')
  const headers = (await request.get(DECK)).headers()

  expect(headers['content-security-policy']).toContain('frame-ancestors \'self\'')
  expect(headers['content-security-policy']).toMatch(/script-src 'self' 'nonce-[^']+'/)
  expect(headers['x-content-type-options']).toBe('nosniff')
  expect(headers['x-powered-by']).toBeUndefined()
})

test('every component renders within the policy of the page', async ({ page }) => {
  await page.addInitScript(() => {
    const reports: string[] = ((window as any).__violations = [])
    document.addEventListener('securitypolicyviolation', event =>
      reports.push(`${event.violatedDirective} ${event.blockedURI}`))
  })
  await page.goto(DECK)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await expect(page.locator('.mermaid-container > svg')).toHaveCount(1)

  expect(await page.evaluate(() => (window as any).__violations as string[])).toEqual([])
})

// The fixture diagram is taller than the slide: drawn at its own size, it
// would pass the bottom of the article.
for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
  test(`a Mermaid diagram ends above the bottom of the slide at ${viewport.width} × ${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto(`${DECK}#/mermaid`)
    const svg = page.locator('section#mermaid .mermaid-container > svg')
    await expect(svg).toHaveCount(1)

    await expect.poll(() => svg.evaluate((el) => {
      const section = el.closest('section')!
      const article = el.closest('article')!
      const ratio = section.getBoundingClientRect().height / section.offsetHeight
      const paddings = Number.parseFloat(getComputedStyle(section).paddingBottom) + Number.parseFloat(getComputedStyle(article).paddingBottom)
      return Math.round(section.getBoundingClientRect().bottom - paddings * ratio - el.getBoundingClientRect().bottom)
    })).toBeGreaterThanOrEqual(0)
  })
}

test('the enlarge button opens a Mermaid diagram on a click and on Enter', async ({ page }) => {
  await page.goto(`${DECK}#/mermaid`)
  const button = page.locator('section#mermaid .expand-button')
  const overlay = page.locator('.mermaid-fullscreen-content > svg')
  await expect(page.locator('section#mermaid .mermaid-container > svg')).toHaveCount(1)

  await page.locator('section#mermaid .mermaid-diagram').hover()
  await button.click()
  await expect(overlay).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(overlay).toHaveCount(0)

  await button.focus()
  await page.keyboard.press('Enter')
  await expect(overlay).toBeVisible()
  await page.keyboard.press('Escape')

  await button.focus()
  await page.keyboard.press('Space')
  await expect(overlay).toBeVisible()
  await expect(page).toHaveURL(/#\/mermaid$/)
})

const STEPS_DECK = '/slides/schema-par-etapes'

/** The texts of the nodes and of the links that a Mermaid diagram shows, and the `data-id` of its lines. */
function shownParts(drawing: Locator): Promise<string[]> {
  return drawing.evaluate(svg => [...svg.querySelectorAll('.nodes > g, .edgeLabels .label, .flowchart-link')]
    .filter(part => getComputedStyle(part).visibility === 'visible')
    .map(part => part.getAttribute('data-id')?.concat(part.textContent) ?? part.textContent.trim())
    .sort())
}

// The deck names the node « Trouver une idée » in no step, and the id of its
// last node, `ligne`, ends the id of another, `mise_en_ligne`.
const DIAGRAM_STEPS = [
  ['Trouver une idée'],
  ['Rédiger', 'L_idee_A_0', 'L_idee_A_0'],
  ['Corriger', 'L_A_B_0', 'L_A_B_0une relecture'],
  ['Publier', 'L_B_mise_en_ligne_0', 'L_B_mise_en_ligne_0'],
  ['Mesurer', 'L_mise_en_ligne_ligne_0', 'L_mise_en_ligne_ligne_0'],
]

test('the steps of a Mermaid diagram show its nodes, then each link with the later of its two nodes', async ({ page }) => {
  await page.goto(`${STEPS_DECK}#/0/1`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  const drawing = page.locator('section.present .mermaid-container > svg')
  await expect(drawing).toHaveCount(1)
  for (const step of DIAGRAM_STEPS.keys()) {
    if (step)
      await page.keyboard.press('ArrowRight')
    await expect.poll(() => shownParts(drawing)).toEqual(DIAGRAM_STEPS.slice(0, step + 1).flat().sort())
  }
})

const FRAMES_DECK = '/slides/cadres'

test('a frame loads when its slide is shown', async ({ page }) => {
  await serveFramedPage(page)
  await page.goto(FRAMES_DECK)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  const frame = page.locator('section#page-integree iframe')
  await expect(frame).not.toHaveAttribute('src')

  await page.evaluate(() => window.location.hash = '#/page-integree')
  await expect(frame).toHaveAttribute('src', FRAMED_PAGE)
})

// A page that focuses its own field once loaded, as a story's `play` function does.
function serveFocusingPage(page: Page) {
  return page.route(FOCUSING_PAGE, route => route.fulfill({
    contentType: 'text/html',
    body: '<input id="champ"><script>setTimeout(() => { document.getElementById("champ").focus(); window.focused = document.activeElement.id }, 200)</script>',
  }))
}

async function openFocusingFrame(page: Page) {
  await serveFocusingPage(page)
  await page.goto(`${FRAMES_DECK}#/page-qui-prend-le-focus`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  const frame = page.locator('section#page-qui-prend-le-focus iframe')
  await expect(frame).toHaveAttribute('src', FOCUSING_PAGE)
  await expect.poll(() => page.frame({ url: FOCUSING_PAGE })?.evaluate(() => (window as any).focused)).toBe('champ')
  return frame
}

test('the keyboard stays on the deck when a frame focuses its page', async ({ page }) => {
  await openFocusingFrame(page)
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('IFRAME')

  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(/#\/fin$/)
})

test('the keyboard stays on the deck when the element that held the focus can no longer take it', async ({ page }) => {
  await serveFocusingPage(page)
  await page.goto(FRAMES_DECK)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  // A control of the page holds the focus, then becomes disabled, as the arrow
  // of Reveal on the last slide.
  await page.evaluate(() => {
    const button = document.body.appendChild(document.createElement('button'))
    button.focus()
    button.disabled = true
    window.location.hash = '#/page-qui-prend-le-focus'
  })
  await expect.poll(() => page.frame({ url: FOCUSING_PAGE })?.evaluate(() => (window as any).focused)).toBe('champ')
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('IFRAME')

  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(/#\/fin$/)
})

test('a click activates a frame, and a click beside it gives the keyboard back to the deck', async ({ page }) => {
  const frame = await openFocusingFrame(page)
  const box = (await frame.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(frame).toHaveAttribute('data-frame-active', '')

  await page.locator('section#page-qui-prend-le-focus h2').click()
  await expect(frame).not.toHaveAttribute('data-frame-active')
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(/#\/fin$/)
})

test('the link of a frame shows under it, with or without a caption, and leaves the frame its ratio', async ({ page }) => {
  await page.goto(`${SCREENS_DECK}#/liens-sous-un-ecran`)
  const slide = page.locator('section#liens-sous-un-ecran')
  const links = slide.getByRole('link', { name: 'Ouvrir le lien' })
  await expect(links).toHaveCount(2)
  for (const [index, href] of ['https://example.com/legende', 'https://example.com/seul'].entries()) {
    await expect(links.nth(index)).toBeInViewport()
    await expect(links.nth(index)).toHaveAttribute('href', href)
    await expect(links.nth(index)).toHaveAttribute('target', '_blank')
    await expect(links.nth(index)).toHaveAttribute('rel', 'noopener noreferrer')
  }
  const frame = (await slide.locator('.story-frame__media').last().boundingBox())!
  expect(frame.width / frame.height).toBeCloseTo(1 / 2, 2)
})

test('Tab enters a frame and activates it', async ({ page }) => {
  await openFocusingFrame(page)
  // The deck takes back the focus that the frame takes on load. Firefox then
  // starts the keyboard navigation after the frame and does not wrap around
  // the page, so Tab starts from the title of the slide.
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('IFRAME')
  await page.locator('section#page-qui-prend-le-focus h2').click()
  // A frame of another origin takes the focus a moment after Tab.
  for (let presses = 0; presses < 20; presses++) {
    await page.keyboard.press('Tab')
    const entered = await page.waitForFunction(() => document.activeElement?.tagName === 'IFRAME', null, { timeout: 1000 }).then(() => true, () => false)
    if (entered)
      break
  }

  await page.waitForTimeout(500)
  expect(await page.evaluate(() => [document.activeElement?.tagName, document.activeElement?.hasAttribute('data-frame-active')])).toEqual(['IFRAME', true])
})

test('the print view opens the dialog once every diagram is drawn', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The print view opens the dialog in Chromium only.')
  await page.addInitScript(() => {
    window.print = () => {
      (window as any).__pendingAtPrint = document.querySelectorAll('[data-rendering]').length
    }
  })
  await page.goto(`${DECK}?print-pdf`)
  await expect.poll(() => page.evaluate(() => (window as any).__pendingAtPrint)).toBe(0)
})

test('the print view shows a Mermaid diagram whole, on one page', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The print view opens the dialog in Chromium only.')
  await page.addInitScript(() => {
    window.print = () => document.documentElement.setAttribute('data-printed', '')
  })
  await page.goto(`${STEPS_DECK}?print-pdf`)
  await expect(page.locator('html[data-printed]')).toHaveCount(1, { timeout: 30_000 })
  const drawing = page.locator('.pdf-page .mermaid-container > svg')
  await expect(drawing).toHaveCount(1)
  expect(await shownParts(drawing)).toEqual(DIAGRAM_STEPS.flat().sort())
})

test.describe('below 435px, where Reveal lays the deck out as a scrolling page', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('a link to a slide opens that slide', async ({ page }) => {
    await page.goto(`${DECK}#/pleine-page`)
    await expect(page.locator('.reveal.reveal-scroll.ready')).toHaveCount(1)

    const slide = page.locator('.slides section#fond')
    await expect(slide).toHaveClass(/\bpresent\b/)
    await expect(slide).toBeInViewport({ ratio: 0.9 })
    await expect(page).toHaveURL(/#\/fond$/)
  })

  test('a slide keeps its layout: a centered title, and frames as high as the heading of a screen slide leaves', async ({ page }) => {
    await page.goto(SCREENS_DECK)
    await expect(page.locator('.reveal.reveal-scroll.ready')).toHaveCount(1)

    const slide = (await page.locator('section#ecrans').boundingBox())!
    const title = (await page.locator('section#ecrans h1').boundingBox())!
    expect((title.y + title.height / 2 - slide.y) / slide.height).toBeGreaterThan(0.3)

    const frame = (await page.locator('section#ecran-a-sa-proportion .story-frame__media').boundingBox())!
    expect(frame.width).toBeGreaterThan(300)
    expect(frame.width / frame.height).toBeCloseTo(1000 / 520, 1)
    for (const media of await page.locator('section#galerie-sur-un-ecran .story-frame__media').all())
      expect((await media.boundingBox())!.height).toBeGreaterThan(100)
  })

  for (const [opening, width] of [['at 390px', 390], ['at 1280px, then narrowed to 390px', 1280]] as const) {
    test(`a frame loads once as the page scrolls, with the deck opened ${opening}`, async ({ page }) => {
      const served = await serveFramedPage(page)
      await page.setViewportSize({ width, height: 844 })
      await page.goto(FRAMES_DECK)
      await expect(page.locator('.reveal.ready')).toHaveCount(1)
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(page.locator('.reveal.reveal-scroll')).toHaveCount(1)
      const frame = page.locator('section#page-integree iframe')

      await frame.scrollIntoViewIfNeeded()
      await expect(frame).toHaveAttribute('src', FRAMED_PAGE)
      // Each scroll event makes Reveal sync the pages it loads.
      const viewport = page.locator('.reveal-viewport')
      const bottom = await viewport.evaluate(element => element.scrollTop)
      for (const top of [0, bottom, 0, bottom]) {
        await viewport.evaluate((element, top) => new Promise((resolve) => {
          element.addEventListener('scroll', resolve, { once: true })
          element.scrollTop = top
        }), top)
      }
      await expect(frame).toHaveAttribute('src', FRAMED_PAGE)
      expect(served.count).toBe(1)
    })
  }

  test.describe('the steps of a slide', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/slides/etapes')
      await expect(page.locator('.reveal.reveal-scroll.ready')).toHaveCount(1)
      await expect(page.locator('.slides .fragment')).toHaveCount(15)
      // Snapping would move the scroll away from the positions the tests read.
      await page.locator('.reveal-viewport').evaluate(viewport => viewport.style.setProperty('scroll-snap-type', 'none', 'important'))
    })

    const scrollTo = (page: Page, top: number) => page.locator('.reveal-viewport').evaluate((viewport, top) => {
      viewport.scrollTop = top
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }, top)
    // The scroll holds a slide on screen from the top of its page to one screen above the end of its page.
    const held = (page: Page, id: string) => page.locator(`section#${id}`).evaluate((slide) => {
      const viewport = slide.closest('.reveal-viewport')!
      const { top, height } = slide.closest('.scroll-page')!.getBoundingClientRect()
      return { top: viewport.scrollTop + top, length: height - viewport.clientHeight }
    })

    test('show one by one while the scroll holds the slide, up to the end of the deck', async ({ page }) => {
      for (const [id, steps] of [['premiere-liste', 4], ['deuxieme-liste', 4], ['troisieme-liste', 4], ['derniere-liste', 3]] as const) {
        const { top, length } = await held(page, id)
        for (let step = 0; step <= steps; step++) {
          await scrollTo(page, top + length * step / steps)
          await expect(page.locator(`section#${id} .fragment.visible`), `${id}, step ${step}`).toHaveCount(step)
        }
      }
      expect(await page.locator('.reveal-viewport').evaluate(viewport => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop)).toBeLessThanOrEqual(1)
    })

    test('all show once a fast scroll has passed the slide', async ({ page }) => {
      await scrollTo(page, (await held(page, 'troisieme-liste')).top)
      await expect(page.locator('section#troisieme-liste .fragment.visible')).toHaveCount(0)
      const { top } = await held(page, 'derniere-liste')
      await scrollTo(page, top - 600)
      for (const id of ['premiere-liste', 'deuxieme-liste', 'troisieme-liste'])
        await expect(page.locator(`section#${id} .fragment.visible`), id).toHaveCount(4)
    })
  })
})

test('the diagrams of a deck share the syncs of Reveal', async ({ page }) => {
  // A sync empties the layer of the backgrounds, then fills it again.
  await page.addInitScript(() => {
    const counted = { syncs: 0 }
    Object.assign(window, { counted })
    new MutationObserver(records => records.forEach((record) => {
      if (record.removedNodes.length && (record.target as Element).matches('.reveal > .backgrounds'))
        counted.syncs++
    })).observe(document, { childList: true, subtree: true })
  })
  await page.goto('/slides/diagrammes')
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.locator('.diagram-node.fragment')).toHaveCount(12)
  // Two syncs open the deck, and one follows the six diagrams.
  expect(await page.evaluate(() => (window as unknown as { counted: { syncs: number } }).counted.syncs)).toBeLessThanOrEqual(3)
})

test('no style rule of a deck reaches every element under a `:has()`', async ({ page }) => {
  await page.goto(DECK)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  expect(await wideHasSelectors(page)).toEqual([])
})

test('the deck controls hold no PowerPoint command while the export is on trial, closed in production', async ({ page }) => {
  await page.goto(DECK)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await page.locator('.deck-controls').hover()
  await expect(page.getByRole('button', { name: 'Imprimer ou exporter en PDF' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Exporter en PowerPoint' })).toHaveCount(0)
})

test('Reveal answers the messages of the deck origin, and ignores a frame of another origin', async ({ page }) => {
  await page.goto(DECK)
  await expect(page.locator('.deck-veil')).toBeHidden()
  const setState = JSON.stringify({ method: 'setState', args: [{ indexh: 1 }] })

  await page.evaluate(() => {
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.name = 'foreign'
    document.body.append(frame)
  })
  await page.frame('foreign')!.evaluate(message => parent.postMessage(message, '*'), setState)
  await page.waitForTimeout(300)
  expect(new URL(page.url()).hash).not.toBe('#/1')

  await page.evaluate(message => window.postMessage(message, '*'), setState)
  await expect(page).toHaveURL(/#\/1$/)
})

test('a deck read outside the editor shows the content of an unknown component without its frame', async ({ page }) => {
  await page.goto('/slides/composant-inconnu')
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await expect(page.getByText('Le texte du bloc reste lisible.')).toBeAttached()
  await expect(page.locator('[data-unknown-component]')).toHaveCount(0)
})

test('the settings panel of a deck sends the settings that changed alone', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The body of the request does not depend on the browser.')
  // A retry holds the decks of the earlier attempt.
  const mark = randomBytes(3).toString('hex')
  const folder = `e2e-settings-${mark}`
  const deck = { slug: `e2e-settings-${mark}`, title: `Settings ${mark}` }
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  const created = await page.evaluate(async ({ folder, deck }) => {
    const post = (path: string, body: unknown) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(response => response.ok)
    return [await post('/api/admin/projects', { title: folder, slug: folder }), await post('/api/presentations', { ...deck, project: folder })]
  }, { folder, deck })
  expect(created).toEqual([true, true])

  await gotoHydrated(page, `/projects/${folder}`)
  await page.getByRole('button', { name: `Actions for “${deck.title}”` }).click()
  await page.getByRole('menuitem', { name: 'Settings…' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Variants' }).click()
  await settings.getByRole('combobox', { name: 'Family' }).fill(`Conf ${mark}`)
  await page.keyboard.press('Enter')
  const request = page.waitForRequest(request => request.method() === 'PATCH' && new URL(request.url()).pathname === `/api/admin/decks/${deck.slug}`)
  await settings.getByRole('button', { name: 'Save' }).click()
  expect((await request).postDataJSON()).toEqual({ family: `Conf ${mark}` })
})

test('on a narrow phone, the tabs of the settings of a deck show their whole names in French', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await signInAsOwner(page)
  await page.context().addCookies([{ name: 'vignettes_locale', value: 'fr', url: `http://${SERVERS.first.host}` }])
  await gotoHydrated(page, '/projects/divers')
  await page.getByRole('button', { name: /^Actions / }).first().click()
  await page.getByRole('menuitem', { name: 'Réglages…' }).click()
  const labels = page.getByRole('tab').locator('[data-slot="label"]')
  await expect(labels).toHaveText(['Partage', 'Emplacement', 'Variantes'])
  // `scrollWidth` rounds: the width of the text itself is compared to the one of its box.
  expect(await labels.evaluateAll(elements => elements.filter((element) => {
    const text = document.createRange()
    text.selectNodeContents(element)
    return text.getBoundingClientRect().width > element.getBoundingClientRect().width
  }).length)).toBe(0)
})

test('a frozen deck is closed from its settings, which lock its stable address', async ({ page, request }) => {
  const slug = `e2e-frozen-${randomBytes(3).toString('hex')}`
  const deck = { slug, title: `Frozen ${slug}` }
  const bundle = resolve('.frozen', slug)
  const send = (method: string, path: string, body = {}) => page.evaluate(async ([method, path, body]) => {
    const response = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body })
    return response.ok
  }, [method, path, JSON.stringify(body)] as const)
  await signInAsOwner(page)
  await gotoHydrated(page, '/')
  try {
    expect(await send('POST', '/api/admin/projects', { slug, title: slug })).toBe(true)
    expect(await send('POST', '/api/presentations', { ...deck, project: slug })).toBe(true)
    expect(await send('POST', `/api/presentations/${slug}/publish`)).toBe(true)
    expect(await send('PATCH', `/api/admin/decks/${slug}`, { alias: slug, status: 'public' })).toBe(true)
    mkdirSync(join(bundle, 'slides', `${slug}--standalone`), { recursive: true })
    mkdirSync(join(bundle, 'source'))
    writeFileSync(join(bundle, 'slides', `${slug}--standalone`, 'index.html'), '<h1>Frozen page</h1>')
    writeFileSync(join(bundle, 'source', `${slug}.md`), await (await request.get(`/api/presentations/${slug}/markdown`)).text())
    expect(await send('POST', `/api/presentations/${slug}/freeze`, { bundle: slug })).toBe(true)
    const frozenPage = `/frozen/${slug}/slides/${slug}--standalone/`
    expect((await request.get(frozenPage)).ok()).toBe(true)

    await gotoHydrated(page, `/projects/${slug}`)
    await page.getByRole('button', { name: `Actions for “${deck.title}”` }).click()
    await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toHaveCount(0)
    await page.getByRole('menuitem', { name: 'Settings…' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await settings.getByRole('radio', { name: 'Private' }).click()
    await settings.getByRole('tab', { name: 'Location' }).click()
    await expect(settings.getByRole('textbox', { name: 'Stable address' })).toBeDisabled()
    await settings.getByRole('button', { name: 'Save' }).click()
    await expect(settings).toHaveCount(0)
    expect((await request.get(frozenPage)).ok()).toBe(false)
  }
  finally {
    rmSync(bundle, { recursive: true, force: true })
  }
})

test('a deck draws the icons of the collections of its theme, and no other', async ({ page }) => {
  await page.goto('/slides/icones-du-theme')
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  for (const icon of ['.inline-icon', '.picto-card__icon', '.diagram-area__icon'])
    await expect(page.locator(`svg${icon}:has(*)`), icon).toHaveCount(1)
})

test('a deck whose theme the instance does not know draws the bundled icons and requests none from the public Iconify API', async ({ page }) => {
  const requested: string[] = []
  page.on('request', request => requested.push(request.url()))
  await page.goto('/slides/icones-theme-inconnu')
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  // An icon outside the bundled collections mounts an empty svg, which draws nothing.
  await expect(page.locator('svg.inline-icon:has(*)')).toHaveCount(1)
  expect(requested.filter(url => url.includes('iconify.design'))).toEqual([])
})

test('a code block of each language takes the classes of its roles alike on the deck page and in the preview of the editor', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The highlighting does not depend on the browser.')
  // The fixture deck `coloration` holds a block of each language that a host loads for a deck.
  const markup = (root: Pick<Page, 'locator'>) => Promise.all(DECK_HIGHLIGHT.langs.map(lang => root.locator(`.reveal .slides pre.language-${lang}`).first().evaluate(pre => ({ themes: pre.className, roles: [...pre.querySelectorAll('[class^="code-"]')].map(token => token.className) }))))
  await page.goto(`${STUDIO}/slides/coloration`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  const onDeckPage = await markup(page)
  for (const [index, lang] of DECK_HIGHLIGHT.langs.entries())
    expect(onDeckPage[index]!.roles, lang).not.toEqual([])

  await openEditor(page, '/edit/coloration?solo')
  await editorFrame(page).locator('.cm-line', { hasText: '## Un bloc de chaque langage' }).click()
  await expect(editorFrame(page).locator('.reveal .slides section.present').getByRole('heading', { name: 'Un bloc de chaque langage' })).toBeVisible()
  expect(await markup(editorFrame(page))).toEqual(onDeckPage)
})

test('each image of a deck keeps the address the deck writes', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The addresses do not depend on the browser.')
  await page.goto('/slides/images-du-bac-a-sable')
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  const slides = page.locator('.reveal .slides')
  const images: Record<string, [selector: string, attributes: Record<string, string>]> = {
    'Markdown image': ['article p > img', { src: '/images/placeholder.svg' }],
    'Image and its preview': ['.image-figure img', { 'src': '/images/placeholder.svg', 'data-preview-image': '/images/placeholder.svg' }],
    'Quote': ['.quote-avatar', { src: '/images/placeholder.svg' }],
    'JsonTour': ['.json-tour__shot img', { src: '/images/placeholder.svg' }],
    'StoryFrame and its preview': ['.story-frame__media img', { 'src': '/images/placeholder.svg', 'data-preview-image': '/images/placeholder.svg' }],
    'media': ['.slide-media-pane img', { src: '/images/placeholder.svg' }],
    'preview of a media': ['.slide-media-pane', { 'data-preview-image': '/images/placeholder.svg' }],
    'media behind the text': ['section.layout-media-behind', { 'data-background-image': '/images/placeholder-dark.svg' }],
    'slide-background': ['section[data-background-image="/images/placeholder.svg"]', {}],
    'logo of the operator': ['.slide-brand__operator', { src: '/images/placeholder.svg' }],
  }
  for (const [name, [selector, attributes]] of Object.entries(images)) {
    await expect.soft(slides.locator(selector), name).toHaveCount(1)
    for (const [attribute, value] of Object.entries(attributes))
      await expect.soft(slides.locator(selector), name).toHaveAttribute(attribute, value)
  }
})

test('a Markdown image of a deck draws its address in an img element', async ({ page }) => {
  await page.goto('/slides/images#/1')
  const image = page.locator('.reveal .slides section.present img')
  await expect(image).toHaveJSProperty('complete', true)
  expect(await image.evaluate(img => [img.outerHTML, (img as HTMLImageElement).naturalWidth > 0])).toEqual([
    '<img src="/images/placeholder.svg" alt="Image de substitution">',
    true,
  ])
})

// `host-isolation.css` gives a hidden slide the display that the theme, and Reveal for a stack, set.
for (const deck of ['composants', 'mise-en-page', 'diapositives-sans-titre']) {
  test(`the slides of ${deck} off the screen keep the display of their theme on the deck page`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'The rules of the host page do not depend on the browser.')
    await page.goto(`${STUDIO}/slides/${deck}`)
    await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
    expect(await slideDisplays(page.locator('.reveal'))).toMatchSnapshot(`deck-displays-${deck}.json`)
  })

  test(`the slides of ${deck} off the screen keep the display of their theme in the preview of the editor`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'The rules of the host page do not depend on the browser.')
    await openEditor(page, `/edit/${deck}?solo`)
    await expect(editorFrame(page).locator('.reveal')).toHaveClass(/\bready\b/)
    expect(await slideDisplays(editorFrame(page).locator('.reveal'))).toMatchSnapshot(`deck-displays-${deck}.json`)
  })
}

test('the slides with a media stack their panes when the window of an open deck narrows to a phone', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The rules of the host page do not depend on the browser.')
  await page.setViewportSize({ width: 1280, height: 844 })
  await page.goto(`${STUDIO}/slides/mise-en-page`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.reveal.reveal-scroll')).toHaveCount(1)
  const slides = page.locator('.reveal section.layout-media:not(.layout-media-behind)')
  // Reveal leaves `hidden` on the slides it hid before the window narrowed.
  await expect(slides.and(page.locator('[hidden]'))).not.toHaveCount(0)
  expect(await slides.evaluateAll(sections => [...new Set(sections.map(section => getComputedStyle(section).display))])).toEqual(['flex'])
})

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`in ${colorScheme} mode, a slide takes the computed styles of the deck page`, () => {
    test.use({ colorScheme })

    test('on the deck page', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The rules of the host page do not depend on the browser.')
      await page.goto(`${STUDIO}/slides/styles-du-deck#/1`)
      await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
      expect(await slideStyles(page.locator('.reveal'))).toMatchSnapshot('deck-styles.json')
    })

    test('in the preview of the editor', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The rules of the host page do not depend on the browser.')
      await openEditor(page, '/edit/styles-du-deck?solo')
      await editorFrame(page).locator('.cm-line', { hasText: 'Un paragraphe avec' }).click()
      await expect(editorFrame(page).locator('.reveal .slides section.present table')).toBeVisible()
      expect(await slideStyles(editorFrame(page).locator('.reveal'))).toMatchSnapshot('deck-styles.json')
    })
  })
}

// The rules that the documentation site sets on its own code blocks: those of
// MDC in light mode, those of Docus in dark mode.
const HOST_CODE_RULES = `
  html.light .shiki span { color: var(--shiki-light); background: var(--shiki-light-bg); font-style: var(--shiki-light-font-style); font-weight: var(--shiki-light-font-weight); text-decoration: var(--shiki-light-text-decoration); }
  html.dark .shiki span { color: var(--shiki-dark) !important; background-color: var(--shiki-dark-bg) !important; font-style: var(--shiki-dark-font-style) !important; font-weight: var(--shiki-dark-font-weight) !important; text-decoration: var(--shiki-dark-text-decoration) !important; }
`

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`under the code rules of the documentation site in ${colorScheme} mode`, () => {
    test.use({ colorScheme })

    test('the current line and the marked words of a JsonTour keep their styles', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The rules of the host page do not depend on the browser.')
      await page.goto(`${STUDIO}/slides/styles-du-deck#/2`)
      await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
      // Each host rule applies under the class of its color scheme.
      await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${colorScheme}\\b`))
      await page.keyboard.press('ArrowRight')
      const line = page.locator('.json-tour__line--on')
      await expect(line).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.08)')

      const styles = () => line.evaluate(element => [element, ...element.querySelectorAll('.code-mark, .code-underline')].map((span) => {
        const { color, backgroundColor, fontStyle, fontWeight, textDecorationLine } = getComputedStyle(span)
        return { text: span.textContent, color, backgroundColor, fontStyle, fontWeight, textDecorationLine }
      }))
      const before = await styles()
      expect(before.slice(1).map(({ text }) => text)).toEqual(['gras', 'italique', 'example'])
      await page.addStyleTag({ content: HOST_CODE_RULES })
      // The background of a line changes over a transition.
      await line.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
      expect(await styles()).toEqual(before)
    })
  })
}
