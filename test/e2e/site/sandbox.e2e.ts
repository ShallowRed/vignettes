import type { BrowserContext, Locator, Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, expect, test } from '@playwright/test'
import { readDeckArchive, writeDeckArchive } from '@vignettes/archive'
import { deckArchiveEntries } from '@vignettes/core/deck'
import { pictogramNames } from '@vignettes/core/deck-assets'
import { SPEAKER_VIEW_SCRIPT_HASHES } from '@vignettes/core/render'
import { DECK_HIGHLIGHT } from '@vignettes/nuxt/build/highlight'
import { dragFile, recordDrags } from '../fixtures/file-drag.ts'
import { gotoHydrated } from '../fixtures/hydration.ts'
import { PIXEL } from '../fixtures/pixel.ts'
import { slideDisplays, slideStyles } from '../fixtures/slide-styles.ts'
import { interceptPageViews, umamiOfBuild } from '../fixtures/umami.ts'
import { wideHasSelectors } from '../fixtures/wide-has-selectors.ts'

// The sandbox on the generated site: a deck written without an account, kept
// by the browser, under the policy its pages carry.

const FRENCH = '/fr/bac-a-sable'
const PRESENTER = `${FRENCH}/presenter`

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const EXAMPLE = read('../../../site/app/sandbox/exemple.fr.md')
const PICTOGRAMS = pictogramNames(readdirSync(fileURLToPath(new URL('../../../public/pictograms', import.meta.url)), { recursive: true }) as string[]).length
const fixture = (name: string) => read(`../fixtures/decks/${name}.md`)

// A key of the messages of the editor that a locale lacks, which the plugin
// `missing-messages.client.ts` of the editor writes once the page carries its flag.
const EDITOR_MESSAGE_MISSING = /^\[i18n\] missing \S+ (?:editor|reference)\./

// What a page must not do: report an error or a refusal of its policy, call a
// route of the site, or reach another site by a script.
let faults: string[]

test.beforeEach(async ({ context, baseURL }) => {
  faults = []
  await context.addInitScript(() => {
    (globalThis as { __vignettesMissingMessages?: boolean }).__vignettesMissingMessages = true
  })
  context.on('console', (message) => {
    if (message.type() === 'error' && (!message.text().startsWith('[i18n]') || EDITOR_MESSAGE_MISSING.test(message.text())))
      faults.push(message.text())
  })
  context.on('weberror', error => faults.push(error.error().message))
  context.on('request', (request) => {
    const url = new URL(request.url())
    const own = url.origin === baseURL || url.protocol === 'blob:' || url.protocol === 'data:'
    const byScript = ['fetch', 'xhr', 'ping', 'script'].includes(request.resourceType())
    if (own ? url.pathname.startsWith('/api/') : byScript && url.pathname !== '/api/send')
      faults.push(`request to ${request.url()}`)
  })
})

const source = (page: Page) => page.locator('.cm-content')
const slide = (page: Page) => page.locator('.reveal .slides section.present')
const readOnly = (page: Page) => page.getByText('Celui-ci est en lecture seule.')
const menu = (page: Page) => page.getByRole('button', { name: 'Menu' })
const storedDeck = (page: Page) => page.evaluate(() => localStorage.getItem('vignettes:sandbox:deck'))

/** Opens the sandbox once its preview has drawn the deck, on `deck` when the browser is to keep one already. */
async function openSandbox(page: Page, { path = FRENCH, deck }: { path?: string, deck?: string } = {}) {
  // The presentation and its speaker view open in pages of their own.
  const sent = await interceptPageViews(page.context())
  if (deck !== undefined) {
    await page.goto('/robots.txt')
    await page.evaluate(text => localStorage.setItem('vignettes:sandbox:deck', text), deck)
  }
  await page.goto(path)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  return sent
}

/** Types at the end of the deck. */
async function typeAtEnd(page: Page, text: string) {
  await source(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(text)
}

/** An image on the disk of the person. */
interface ImageFile { name: string, mimeType: string, buffer: Buffer }
// A PNG of one pixel, and an SVG of the repository.
const PNG: ImageFile = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(PIXEL) }
const SVG: ImageFile = { name: 'plan.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(read('../../../public/images/placeholder.svg')) }
/** The address a deck cites an image by (`mediaName` of the core). */
const sourceOf = ({ buffer }: ImageFile, extension: string) => `/media/${createHash('sha256').update(buffer).digest('hex').slice(0, 32)}.${extension}`
const PNG_SOURCE = sourceOf(PNG, 'png')
const SVG_SOURCE = sourceOf(SVG, 'svg')

/** Picks a deck file in the menu of the sandbox. */
async function chooseDeck(page: Page, name: string, content: string | Uint8Array) {
  const chooser = page.waitForEvent('filechooser')
  await menu(page).click()
  await page.getByRole('menuitem', { name: 'Ouvrir un fichier' }).click()
  await (await chooser).setFiles({ name, mimeType: name.endsWith('.zip') ? 'application/zip' : 'text/markdown', buffer: Buffer.from(content) })
}
const opening = (page: Page, name: string) => page.getByRole('dialog', { name: `Ouvrir « ${name} » ?` })
/** Picks a deck file and confirms that it replaces the deck. */
async function openDeck(page: Page, name: string, content: string | Uint8Array) {
  await chooseDeck(page, name, content)
  await opening(page, name).getByRole('button', { name: 'Ouvrir le fichier' }).click()
  await expect(opening(page, name)).toHaveCount(0)
}
/** The file that the browser saves after a click. */
async function downloadBy(page: Page, command: Locator) {
  const download = page.waitForEvent('download')
  await command.click()
  const file = await download
  return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(await file.path())) }
}
const downloadButton = (page: Page) => page.locator('header').filter({ has: page.getByRole('heading', { level: 1 }) }).getByRole('button', { name: 'Télécharger', exact: true })
const downloadDeck = (page: Page) => downloadBy(page, downloadButton(page))
const notice = (page: Page, text: string) => page.getByLabel(/^Notifications/).getByRole('listitem').filter({ hasText: text })

/** The toast that says why an image stays out of the deck. */
const notAdded = (page: Page, name: string) => page.getByLabel(/^Notifications/).getByRole('listitem').filter({ hasText: `L'image « ${name} » n'a pas été ajoutée` })

/** Picks image files in the « Insérer » menu. */
async function chooseImages(page: Page, ...files: ImageFile[]) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Insérer', exact: true }).click()
  await page.getByRole('option', { name: 'Ajouter une image' }).click()
  await (await chooser).setFiles(files)
}

/** Brings a file into the text by a paste at the caret, or by a drop at the start of the line that holds `line`. */
async function bringImage(page: Page, gesture: 'paste' | 'drop', { name, mimeType, buffer }: ImageFile, line = '') {
  await source(page).evaluate((content, { gesture, name, mimeType, base64, line }) => {
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], name, { type: mimeType }))
    const target = [...content.querySelectorAll('.cm-line')].find(element => element.textContent!.includes(line))!
    const { left, top } = target.getBoundingClientRect()
    const init = { bubbles: true, cancelable: true, clientX: left + 2, clientY: top + 4 }
    target.dispatchEvent(gesture === 'paste' ? new ClipboardEvent('paste', { ...init, clipboardData: data }) : new DragEvent('drop', { ...init, dataTransfer: data }))
  }, { gesture, name, mimeType, base64: buffer.toString('base64'), line })
}

/** The names of the images the browser keeps. */
function keptImages(page: Page) {
  return page.evaluate(() => new Promise<string[]>((resolve, reject) => {
    const opening = indexedDB.open('vignettes-sandbox')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      if (!opening.result.objectStoreNames.contains('media'))
        return resolve([])
      const keys = opening.result.transaction('media').objectStore('media').getAllKeys()
      keys.onsuccess = () => resolve(keys.result.map(name => `/media/${name}`).sort())
    }
  }))
}

/** Whether the browser draws the image of the slide on screen, from the address the page gave it. */
const drawn = (page: Page, scheme: 'blob' | 'data') => expect(slide(page).locator(`img[src^="${scheme}:"]`)).toHaveJSProperty('complete', true)

test('the sandbox opens the example deck in the language of the page, without the header of the site', async ({ page }) => {
  for (const { path, title, deck, advice, docs, contact, subject } of [
    { path: FRENCH, title: 'Bac à sable', deck: 'La randonnée de l\'équipe', advice: 'gardez-en une copie', docs: '/fr/docs', contact: 'Nous écrire', subject: 'Vignettes : message depuis le bac à sable' },
    { path: '/en/playground', title: 'Playground', deck: 'The team hike', advice: 'keep a copy', docs: '/en/docs', contact: 'Write to us', subject: 'Vignettes: message from the playground' },
  ]) {
    await openSandbox(page, { path })
    await expect(page).toHaveTitle(new RegExp(`^${title}`))
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    await expect(source(page)).toContainText(deck)
    await expect(page.getByRole('banner')).toHaveCount(0)
    await expect(page.getByRole('contentinfo')).toHaveCount(0)
    await menu(page).click()
    await expect(page.getByRole('menu').getByText(advice)).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Documentation' })).toHaveAttribute('href', docs)
    await expect(page.getByRole('menuitem', { name: contact })).toHaveAttribute('href', `mailto:contact@vignettes.io?subject=${encodeURIComponent(subject)}`)
    // A visit that changes nothing keeps nothing: the other language opens its own example.
    expect(await storedDeck(page)).toBeNull()
  }
  expect(faults).toEqual([])
})

test('the short address leads to the French sandbox', async ({ page }) => {
  await interceptPageViews(page)
  await page.goto('/bac-a-sable')
  await expect(page).toHaveURL(/\/fr\/bac-a-sable$/)
})

test('a page of the sandbox carries its policy, with the hash of each of its inline scripts', async ({ page }) => {
  for (const path of [FRENCH, '/en/playground', PRESENTER, '/en/playground/presenter']) {
    const html = await (await page.request.get(path)).text()
    await openSandbox(page, { path })
    const { policy, inline, handlers } = await page.evaluate((html) => {
      const generated = new DOMParser().parseFromString(html, 'text/html')
      return {
        policy: generated.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content')!,
        inline: [...generated.querySelectorAll('script:not([src])')].map(script => script.textContent!),
        handlers: [...generated.querySelectorAll('*')].flatMap(element => element.getAttributeNames().filter(name => name.startsWith('on'))),
      }
    }, html)
    const hashes = inline.map(text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`)
    const { host } = await umamiOfBuild(page)
    const directives = Object.fromEntries(policy.split(';').filter(Boolean).map(directive => directive.trim().split(' ')).map(([name, ...sources]) => [name, sources.sort()]))
    expect(directives, path).toEqual({
      'script-src': ['\'self\'', '\'wasm-unsafe-eval\'', '\'unsafe-eval\'', ...Object.values(SPEAKER_VIEW_SCRIPT_HASHES).map(hash => `'${hash}'`), ...hashes].sort(),
      'connect-src': ['\'self\'', 'blob:', ...(host ? [new URL(host).origin] : [])].sort(),
      'worker-src': ['\'self\'', 'blob:'],
      'base-uri': ['\'none\''],
      'object-src': ['\'none\''],
    })
    expect(handlers, path).toEqual([])
  }
})

test('a full session of the editor calls no route, no other site and breaks no rule of the policy', async ({ page }) => {
  // The trace of the thousands of icons on screen takes longer than the rest.
  test.slow()
  const OTHER = 'https://images.example.com'
  await page.context().route(`${OTHER}/**`, route => route.fulfill(route.request().url().endsWith('.svg')
    ? { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>' }
    : { contentType: 'text/html', body: '<p>Une page</p>' }))
  await openSandbox(page)

  // The completion of an icon, by its prefix, then a name that Remix does not hold.
  await typeAtEnd(page, '\n---\n\n### Une icône :i{name="ri:home-')
  await expect(page.locator('.cm-tooltip-autocomplete li').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.type('zzz"}')
  await expect(slide(page).getByRole('heading')).toContainText('Une icône')
  for (let i = 0; i < 'zzz"}'.length; i++)
    await page.keyboard.press('Backspace')
  await page.keyboard.type('line"}')
  await expect(slide(page).locator('svg path, .iconify').first()).toBeVisible()

  // The symbols: an icon by its name, then the pictograms.
  await page.getByRole('button', { name: 'Icônes', exact: true }).click()
  const symbols = page.getByRole('dialog', { name: 'Icônes et pictogrammes' })
  await symbols.getByPlaceholder('Rechercher une icône').fill('maison')
  await expect(symbols.getByRole('button', { name: 'home', exact: true })).toBeVisible()
  await symbols.getByRole('tab', { name: 'Pictogrammes' }).click()
  await symbols.getByPlaceholder('Rechercher un pictogramme').fill('')
  await expect(symbols.getByRole('listitem')).toHaveCount(PICTOGRAMS)
  await page.keyboard.press('Escape')

  // The help and the menus, which draw the icons of the interface.
  await page.getByRole('button', { name: 'Aide', exact: true }).click()
  const help = page.getByRole('dialog', { name: 'Aide' })
  await help.getByRole('tab', { name: 'Raccourcis' }).click()
  await expect(help.getByText('Gras', { exact: true })).toBeVisible()
  await expect(help.getByText('Enregistrer le brouillon')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await page.getByRole('button', { name: 'Insérer', exact: true }).click()
  await expect(page.getByPlaceholder('Rechercher par nom')).toBeVisible()
  await expect(page.getByRole('option', { name: 'Ajouter une image' })).toBeVisible()
  await page.keyboard.press('Escape')

  // An image and a frame of another site.
  await typeAtEnd(page, `\n\n---\n\n### Ailleurs\n\n![Un carré](${OTHER}/carre.svg)\n\n::Iframe{src="${OTHER}/page" height="200px"}\n::\n`)
  await expect(slide(page).getByRole('img', { name: 'Un carré' })).toHaveJSProperty('naturalWidth', 4)
  await expect(slide(page).frameLocator('iframe').getByText('Une page')).toBeVisible()
  expect(faults).toEqual([])

  // A script that another one adds to the page does not run.
  await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'globalThis.injected = true'
    document.body.append(script)
  })
  expect(await page.evaluate(() => 'injected' in globalThis)).toBe(false)
  await expect.poll(() => faults).toEqual([expect.stringContaining('Content Security Policy')])
})

for (const [name, viewport] of Object.entries({ computer: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test(`the editor takes the place of the frame of the generated page on a ${name}`, async ({ page, browser, baseURL }) => {
    // Without its scripts, the page stays on the frame.
    const still = await browser.newContext({ baseURL, viewport, javaScriptEnabled: false })
    const frame = await still.newPage()
    await frame.goto(FRENCH)
    const pending = await frame.getByRole('status').locator(':scope > *').evaluateAll(panes => panes.map(pane => pane.getBoundingClientRect().toJSON()))
    await still.close()

    await page.setViewportSize(viewport)
    await openSandbox(page)
    const panes = await Promise.all([page.getByRole('region', { name: 'Source de la présentation' }), page.getByRole('region', { name: 'Aperçu' })]
      .map(pane => pane.evaluate(element => element.getBoundingClientRect().toJSON())))
    expect(pending).toEqual(panes)
  })
}

test('a deck and the choices of the editor come back after a reload', async ({ page }) => {
  await openSandbox(page)
  await typeAtEnd(page, '\n---\n\n### Une diapositive écrite ici\n')
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await page.reload()
  await expect(source(page)).toContainText('La randonnée')
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await storedDeck(page)).toBe(`${EXAMPLE}\n---\n\n### Une diapositive écrite ici\n`)
  // The other language reads the same deck.
  await openSandbox(page, { path: '/en/playground' })
  await expect(source(page)).toContainText('La randonnée')
})

test('a deck the browser does not keep stays in the editor, with a notice', async ({ page }) => {
  await openSandbox(page)
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  // The notice takes room from the text at the first key, and the next ones keep their order.
  await typeAtEnd(page, 'Une ligne de plus')
  await expect(page.getByText('Ce navigateur n\'a pas enregistré')).toBeVisible()
  await expect(page.getByText('Cette présentation est enregistrée')).toHaveCount(0)
  await expect(source(page)).toContainText('Une ligne de plus')
  // The browser asks before the tab takes this text away.
  const leaving = page.waitForEvent('dialog')
  page.reload().catch(() => {})
  const question = await leaving
  expect(question.type()).toBe('beforeunload')
  await question.dismiss()
  await expect(source(page)).toContainText('Une ligne de plus')
  // The header keeps its download beside the one of the notice, which the outline covers on a phone.
  await expect(page.getByRole('button', { name: 'Télécharger', exact: true })).toHaveCount(2)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  const file = await downloadDeck(page)
  expect([file.name, Buffer.from(file.bytes).toString()]).toEqual(['la-randonnee-de-lequipe.md', `${EXAMPLE}Une ligne de plus`])
  await page.getByRole('button', { name: 'Fermer le plan' }).click()

  // No other deck takes the place of this one, which is in this tab alone.
  await openDeck(page, 'autre.md', '# Autre\n')
  await expect(notice(page, '« autre.md » n\'a pas été ouvert')).toContainText('il n\'a plus assez de place')
  await expect(source(page)).toContainText('Une ligne de plus')
  await expect(page.getByText('Ce navigateur n\'a pas enregistré')).toBeVisible()
})

test('the header of the sandbox shows its whole title on a tablet', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await openSandbox(page)
  const title = page.getByRole('heading', { name: 'Bac à sable', exact: true })
  expect(await title.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)
})

test('the first commands of the toolbar keep to one line inside their pane, and a tooltip names an icon alone', async ({ page }) => {
  await openSandbox(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const commands = ['Diapositive', 'Mise en page', 'Propriétés', 'Insérer', 'Icônes', 'Aide'].map(button)
  const onOneLine = async (width: number) => {
    await page.setViewportSize({ width, height: 900 })
    for (const command of commands)
      await expect(command).toBeInViewport({ ratio: 1 })
    const tops = await Promise.all(commands.map(async command => (await command.boundingBox())!.y))
    expect(new Set(tops).size, `lines at ${width} px`).toBe(1)
  }
  for (const width of [390, 1280, 1440])
    await onOneLine(width)
  // The outline takes its width from the pane.
  await button('Plan').click()
  for (const width of [1440, 1280])
    await onOneLine(width)
  await button('Propriétés').hover()
  await expect(page.getByRole('tooltip', { name: 'Propriétés', exact: true })).toBeAttached()
})

// An icon shows in a slide of the site when the bundle of the site holds it and
// when it is an SVG element: `host-isolation.css` keeps the style sheet of the
// icons off a slide.
test('a thumbnail of the outline shows the icon of a web page or of a story in the place of its frame', async ({ page }) => {
  await openSandbox(page, { deck: [
    '---\ntitle: Cadres\nstorybook: https://sb.example\n---\n\n# Cadres',
    ':layout{media="right" src="https://example.com"}\n\nUne page.',
    ':layout{media="right" src="story:button--primary"}\n\nUne story.',
    '::Iframe{src="https://example.com"}\n::',
    '::StoryFrame{story="button--primary"}\n::',
    '::Iframe{src="https://example.com" height="100%"}\n::',
  ].join('\n\n---\n\n') })
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await page.getByRole('button', { name: 'Afficher les miniatures' }).click()
  // The globe of `Iframe` holds a circle, the window of `StoryFrame` a rectangle.
  for (const [row, shape] of [['1.0', 'circle'], ['2.0', 'rect'], ['3.0', 'circle'], ['4.0', 'rect'], ['5.0', 'circle']]) {
    const icon = page.locator(`[data-row="${row}"] .outline-thumbnail svg`)
    await expect(icon).toBeVisible()
    await expect(icon.locator(shape!)).toHaveCount(1)
  }
})

// Mermaid calls the colors and the arrowheads of a drawing by id, and the
// outline comes before the preview in the page.
test('a thumbnail of the outline draws a Mermaid diagram as the preview does, and an anchor opens the slide of the preview', async ({ page }) => {
  await openSandbox(page, { deck: [
    '---\ntitle: Schéma\n---\n\n# Schéma\n\n[Les étapes](#etapes)',
    '## Étapes\n\n::Mermaid\n```mermaid\nflowchart LR\n  A[Un] --> B[Deux]\n```\n::',
    '## Flux\n\n::Mermaid\n```mermaid\nsankey-beta\nUn,Deux,10\n```\n::',
    '## Séquence\n\n::Mermaid\n```mermaid\nsequenceDiagram\n  Un->>Deux: Demande\n```\n::',
  ].join('\n\n---\n\n') })
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await page.getByRole('button', { name: 'Afficher les miniatures' }).click()
  const [copy, drawing] = [page.locator('[data-row="1.0"] .outline-thumbnail'), slide(page)].map(host => host.locator('.mermaid-container > svg'))
  await expect(copy!).toBeVisible()
  await slide(page).getByRole('link', { name: 'Les étapes' }).click()
  await expect(drawing!).toBeVisible()

  /** The colors of the shapes and of the texts of a drawing, and whether it holds the arrowhead of each arrow. */
  const look = (svg: Locator) => svg.evaluate(root => [...root.querySelectorAll('rect, path, line, text, p')].map((element) => {
    const { fill, stroke, color } = getComputedStyle(element)
    const arrowhead = element.getAttribute('marker-end')?.replace(/^url\((.*)\)$/, '$1')
    return { fill, stroke, color, ...(arrowhead && { arrowhead: root.querySelector(arrowhead) !== null }) }
  }))
  expect(await look(copy!)).toEqual(await look(drawing!))
  const sequence = '.mermaid-container > svg[aria-roledescription="sequence"]'
  await expect(page.locator(`[data-row="3.0"] ${sequence}`)).toBeVisible()
  expect(await look(page.locator(`[data-row="3.0"] ${sequence}`))).toEqual(await look(page.locator(`.reveal.ready ${sequence}`)))

  // The title of a slide can give an id as `node-1`, which Mermaid writes in a sankey.
  await expect(page.locator('[data-row="2.0"] .mermaid-container > svg')).toBeVisible()
  const ids = await page.locator('.outline-thumbnail [id]').evaluateAll(copies => copies.map(({ id }) => id))
  expect(ids.filter(id => !id.includes('mermaid-'))).toEqual([])
  const shared = await page.evaluate(ids => ids.filter(id => document.querySelectorAll(`[id="${id}"]`).length > 1), ids)
  expect(shared).toEqual([])
})

test('a sequence diagram fits its frame, and its texts read on a light slide and on a veiled photo, under a theme of Mermaid too', async ({ page }) => {
  const diagram = (init = '', theme = '', group = '') => `::Mermaid${theme}\n\`\`\`mermaid\n${init}sequenceDiagram\n  title Demandes\n  autonumber\n  actor Un\n${group}  loop Chaque jour\n    Un->>Deux: Demande\n  end\n  Deux-->>Un: Réponse\n\`\`\`\n::`
  const veiled = `:layout{media="behind" src="${PNG_SOURCE}" veil="60%"}`
  await openSandbox(page, { deck: [
    `---\ntitle: Séquence\n---\n\n## Fond clair\n\n${diagram()}`,
    `## Photo sous voile\n\n${veiled}\n\n${diagram()}`,
    `## Thème sombre, fond clair\n\n${diagram('%%{init: {"theme":"dark"}}%%\n')}`,
    `## Thème clair, photo sous voile\n\n${veiled}\n\n${diagram('%%{init: {"theme":"forest"}}%%\n')}`,
    `## Thème clair en attribut, photo sous voile\n\n${veiled}\n\n${diagram('', '{theme="forest"}', '  box transparent Groupe\n  participant Trois@{ "type": "entity" }\n  participant Quatre@{ "type": "database" }\n  end\n')}`,
  ].join('\n\n---\n\n') })
  const drawings = page.locator('.reveal.ready .mermaid-container > svg')
  await expect(drawings).toHaveCount(5)

  const measures = await drawings.evaluateAll(svgs => (svgs as SVGSVGElement[]).map((svg) => {
    const luminance = (element: Element, paint: 'fill' | 'stroke' = 'fill') => {
      const [r, g, b] = getComputedStyle(element)[paint].match(/[\d.]+/g)!.map((value) => {
        const channel = Number(value) / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      }) as [number, number, number]
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const number = luminance(svg.querySelector('.sequenceNumber')!)
    const badge = luminance(svg.querySelector('[id$="-sequencenumber"] circle')!)
    const { y, height } = svg.viewBox.baseVal
    const head = svg.querySelector<SVGGraphicsElement>('.actor-man circle')!.getBBox()
    const badges = [...svg.querySelectorAll('line[marker-start*="sequencenumber"]')].map(line => Number(line.getAttribute('y1')))
    const texts = [...svg.querySelectorAll('.messageText, .loopText > tspan, .actor-man tspan, [data-type="database"] tspan, text.text tspan, :scope > text:not([class])')].map(text => luminance(text))
    const lines = [...svg.querySelectorAll('.actor-line, .loopLine, .actor-man line, rect.rect')].map(line => luminance(line, 'stroke'))
    return { lines: new Set(lines).size, darkest: Math.min(...texts, ...lines), lightestText: Math.max(...texts), above: head.y - y, below: y + height - Math.max(...badges), lightBadge: badge > number, contrast: (Math.max(badge, number) + 0.05) / (Math.min(badge, number) + 0.05) }
  }))
  expect(measures.map(({ lightBadge }) => lightBadge)).toEqual([false, true, false, true, true])
  for (const { above, below, contrast, lightBadge, lines, darkest, lightestText } of measures) {
    // The stroke of the head, and the radius of a badge.
    expect(above).toBeGreaterThan(2)
    expect(below).toBeGreaterThan(12.5)
    expect(contrast).toBeGreaterThan(4.5)
    if (lightBadge) {
      expect(darkest).toBeGreaterThan(0.5)
      expect(lines).toBe(1)
    }
    else {
      expect(lightestText).toBeLessThan(0.1)
    }
  }
})

test('the enlarged view of a diagram reads on its white background, from a veiled photo and under a theme of Mermaid too, in the typography of the deck', async ({ page }) => {
  const diagrams = ['sequenceDiagram\n  Un->>Deux: Demande...', 'flowchart LR\n  A -->|Demande...| B']
  const slides = ['', '{theme="forest"}'].flatMap(theme => diagrams.map(diagram =>
    `## Photo sous voile\n\n:layout{media="behind" src="${PNG_SOURCE}" veil="60%"}\n\n::Mermaid${theme}\n\`\`\`mermaid\n${diagram}\n\`\`\`\n::`)).join('\n\n---\n\n')
  await openSandbox(page, { deck: slides })
  await expect(page.locator('.reveal.ready .mermaid-container > svg')).toHaveCount(4)
  const enlarged = page.locator('.mermaid-fullscreen-space')
  for (const slide of [0, 1, 2, 3]) {
    await page.locator('.reveal.ready .expand-button').nth(slide).dispatchEvent('click')
    await expect(enlarged.locator('svg')).toHaveCount(1)
    await expect(enlarged).toContainText('Demande…')
    await expect(enlarged).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    const contrast = await enlarged.locator('.messageText, .messageLine0, .flowchart-link').evaluateAll(parts => Math.min(...parts.map((part) => {
      const { fill, stroke } = getComputedStyle(part)
      const [r, g, b] = (part.matches('text') ? fill : stroke).match(/[\d.]+/g)!.map((value) => {
        const channel = Number(value) / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      }) as [number, number, number]
      return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
    })))
    // The lighter accent of a slide on a photo reaches 3.1 on white.
    expect(contrast).toBeGreaterThan(4.5)
    await page.keyboard.press('Escape')
    await expect(enlarged).toHaveCount(0)
  }

  await openSandbox(page, { deck: `---\nlang: en\n---\n\n${slides}` })
  await page.locator('.reveal.ready .expand-button').first().dispatchEvent('click')
  await expect(enlarged).toContainText('Demande...')
})

test('the preview takes the typography of the language chosen in the frontmatter', async ({ page }) => {
  await openSandbox(page, { deck: '---\ntitle: Langue\nlang: fr\n---\n\n## Suite...\n' })
  const heading = slide(page).getByRole('heading')
  await expect(heading).toHaveText('Suite…')
  for (const [lang, title] of [['en', 'Suite...'], ['fr', 'Suite…']] as const) {
    await source(page).locator('.cm-line', { hasText: 'lang:' }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    await page.keyboard.type(lang)
    // The preview waits while the list of suggestions is open.
    await page.locator('.cm-tooltip-autocomplete').getByRole('option').click()
    await expect(heading).toHaveText(title)
  }
})

test('a browser that blocks the data of the site leaves the deck writable, and the page says that it keeps nothing', async ({ baseURL }, testInfo) => {
  // The setting « Block all sites from saving data » of Chromium, in the profile the browser starts with.
  const profile = testInfo.outputPath('profile')
  mkdirSync(join(profile, 'Default'), { recursive: true })
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({ profile: { default_content_setting_values: { cookies: 2 } } }))
  const context = await chromium.launchPersistentContext(profile, { baseURL, channel: 'chromium' })
  const page = await context.newPage()
  await openSandbox(page)
  expect(await page.evaluate(() => {
    try {
      return Boolean(localStorage)
    }
    catch (error) {
      return (error as Error).name
    }
  })).toBe('SecurityError')

  await expect(page.getByText('Ce navigateur bloque l\'enregistrement des données de ce site.')).toBeVisible()
  await expect(readOnly(page)).toHaveCount(0)
  await expect(page.getByText('Cette présentation est enregistrée')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Présenter' })).toBeDisabled()
  await typeAtEnd(page, 'Une ligne de plus')
  await expect(source(page)).toContainText('Une ligne de plus')
  await chooseImages(page, PNG)
  await expect(notAdded(page, PNG.name)).toContainText('il bloque les données de ce site')
  expect(await page.locator('.cm-content').textContent()).not.toContain('/media/')
  await openDeck(page, 'autre.md', '# Autre\n')
  await expect(source(page)).toHaveText('# Autre')
  await expect(page.getByText('Ce navigateur bloque l\'enregistrement')).toBeVisible()
  expect(Buffer.from((await downloadDeck(page)).bytes).toString()).toBe('# Autre\n')

  // The rest of the site opens too.
  await page.goto('/fr')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.goto('/fr/docs/writing/components')
  await expect(page.locator('.reveal.ready').first()).toBeVisible()
  expect(faults).toEqual([])
  await context.close()
})

test('an image picked, dropped or pasted shows on the slide, and after a reload that skips the cache', async ({ page }) => {
  await openSandbox(page, { deck: '# Un\n\nPremier\n\n---\n\n### Deux\n\nDeuxième\n\n---\n\n### Trois\n\nTroisième\n' })
  await page.locator('.cm-line', { hasText: 'Premier' }).click()
  await chooseImages(page, SVG)
  await drawn(page, 'data')
  await bringImage(page, 'drop', PNG, 'Deuxième')
  await expect(slide(page)).toContainText('Deuxième')
  await drawn(page, 'blob')
  await page.locator('.cm-line', { hasText: 'Troisième' }).click()
  await page.keyboard.press('End')
  await bringImage(page, 'paste', PNG)
  await expect(slide(page)).toContainText('Troisième')
  await drawn(page, 'blob')
  expect((await storedDeck(page))!.match(/\/media\/[^"]+/g)).toEqual([SVG_SOURCE, PNG_SOURCE, PNG_SOURCE])
  expect(await keptImages(page)).toEqual([PNG_SOURCE, SVG_SOURCE].sort())

  for (const reload of [() => page.reload(), async () => {
    const devtools = await page.context().newCDPSession(page)
    const loaded = page.waitForEvent('load')
    await devtools.send('Page.reload', { ignoreCache: true })
    await loaded
  }]) {
    await reload()
    await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
    await page.locator('.cm-line', { hasText: 'Troisième' }).click()
    await drawn(page, 'blob')
  }
  expect(faults).toEqual([])
})

test('a file dropped outside the text leaves the page in place, and an image dropped on the slide goes in at the caret, after the selected word', async ({ page }) => {
  await openSandbox(page, { deck: '# Un\n\nPremier\n\n---\n\n### Deux\n\nDeuxième\n' })
  const image = fileURLToPath(new URL('../../../public/images/placeholder.svg', import.meta.url))
  const text = fileURLToPath(new URL('../../../package.json', import.meta.url))
  const preview = page.getByRole('group', { name: 'Diapositive' })
  await page.locator('.cm-line', { hasText: 'Deuxième' }).click()
  await page.keyboard.press('End')
  await expect(slide(page)).toContainText('Deuxième')
  await page.evaluate(() => Object.assign(globalThis, { stayed: true }))
  const kept = await storedDeck(page)
  const drags = await recordDrags(page)
  for (const [zone, file] of [
    [page.getByRole('heading', { name: 'Bac à sable' }), image],
    [page.getByRole('button', { name: 'Mise en page' }), image],
    [page.getByRole('button', { name: 'Plan', exact: true }), image],
    [page.locator('.cm-lineNumbers .cm-gutterElement').nth(3), image],
    [preview, text],
  ] as const)
    await (await dragFile(page, zone, file)).drop()
  await page.getByRole('button', { name: 'Aide', exact: true }).click()
  await (await dragFile(page, page.getByRole('dialog', { name: 'Aide' }), image)).drop()
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await drags()).length).toBeGreaterThanOrEqual(6)
  expect(await drags()).not.toContain(false)
  expect([await page.evaluate(() => 'stayed' in globalThis), page.context().pages().length]).toEqual([true, 1])
  expect(await storedDeck(page)).toBe(kept)

  const refused = await dragFile(page, preview, text)
  await expect(preview).not.toHaveClass(/--drop\b/)
  await refused.drop()
  await expect(notice(page, '« package.json » n\'a pas été ouvert').first()).toContainText('ouvre un fichier .md, .markdown ou .zip')
  await page.locator('.cm-content').focus()
  for (const _ of 'Deuxième')
    await page.keyboard.press('Shift+ArrowLeft')
  const taken = await dragFile(page, preview, image)
  await expect(preview).toHaveClass(/--drop\b/)
  await taken.drop()
  const placed = `${kept}\n::Image{src="${SVG_SOURCE}" alt=""}\n::\n`
  await expect.poll(() => storedDeck(page)).toBe(`${placed}\n`)
  await page.keyboard.type('Fin')
  await expect.poll(() => storedDeck(page)).toBe(`${placed}Fin\n`)
  await drawn(page, 'data')
  expect(page.context().pages()).toHaveLength(1)
})

test('an image dropped on the photo of a slide takes its place, wherever the caret is, and undoes', async ({ page }) => {
  const photo = ':layout{media="right" src="/photo.webp" alt="Des feuilles"}'
  const deck = `# Un\n\n${photo}\n\nPremier\n\n---\n\n### Deux\n\nDeuxième\n`
  await openSandbox(page, { deck })
  const image = fileURLToPath(new URL('../../../public/images/placeholder.svg', import.meta.url))
  await page.locator('.cm-line', { hasText: 'Deuxième' }).click()
  await expect(slide(page)).toContainText('Deuxième')
  // A click tried while the slides pass scrolls the frame, and lands beside the button.
  await page.locator('.reveal .slides').evaluate(slides => Promise.allSettled(slides.getAnimations({ subtree: true }).map(animation => animation.finished)))
  await page.getByRole('button', { name: 'Diapositive précédente' }).click()
  const pane = slide(page).locator('.slide-media-pane')
  await (await dragFile(page, pane, image)).drop()
  const placed = deck.replace('/photo.webp', SVG_SOURCE)
  await expect.poll(() => storedDeck(page)).toBe(placed)
  await expect(pane.locator('img')).toHaveAttribute('src', /^data:/)
  await (await dragFile(page, slide(page).getByText('Premier'), image)).drop()
  await expect.poll(() => storedDeck(page)).toContain(`::Image{src="${SVG_SOURCE}" alt=""}`)
  expect(await storedDeck(page)).toContain(photo.replace('/photo.webp', SVG_SOURCE))
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => storedDeck(page)).toBe(placed)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => storedDeck(page)).toBe(deck)
})

test('an image dropped on a slide takes the place of the photo behind it, except on its texts and its components', async ({ page }) => {
  const photo = ':layout{media="behind" src="/photo.webp" veil="40%"}'
  const deck = `### Un\n\n${photo}\n:quicklink{text="Plan" href="https://exemple.fr"}\n\nPremier\n`
  await openSandbox(page, { deck })
  const image = fileURLToPath(new URL('../../../public/images/placeholder.svg', import.meta.url))
  // Behind a veil, the pane of the texts covers the whole slide.
  await (await dragFile(page, page.getByRole('group', { name: 'Diapositive' }), image)).drop()
  await expect.poll(() => storedDeck(page)).toBe(deck.replace('/photo.webp', SVG_SOURCE))
  await expect(slide(page)).toHaveAttribute('data-background-image', /^data:/)
  for (const [count, content] of ['.slide-content-pane p', '.slide-quicklink', '.slide-content-pane img'].entries()) {
    await (await dragFile(page, slide(page).locator(content).first(), image)).drop()
    await expect(slide(page).locator('.slide-content-pane img')).toHaveCount(count + 1)
  }
  await expect.poll(() => storedDeck(page)).toContain(photo.replace('/photo.webp', SVG_SOURCE))
})

test('each attribute of a deck that takes an image has the address of the page', async ({ page }) => {
  await openSandbox(page)
  await page.locator('.cm-line', { hasText: 'huit' }).click()
  await chooseImages(page, PNG, SVG)
  await expect.poll(() => keptImages(page)).toHaveLength(2)
  const asked: string[] = []
  page.on('request', request => asked.push(new URL(request.url()).pathname))
  await openSandbox(page, { deck: fixture('images-du-bac-a-sable').replaceAll('/images/placeholder-dark.svg', SVG_SOURCE).replaceAll('/images/placeholder.svg', PNG_SOURCE) })
  for (const [name, [selector, ...attributes]] of Object.entries({
    'Markdown image': ['article p > img', 'src'],
    'Image and its preview': ['.image-figure img', 'src', 'data-preview-image'],
    'Quote': ['.quote-avatar', 'src'],
    'JsonTour': ['.json-tour__shot img', 'src'],
    'StoryFrame and its preview': ['.story-frame__media img', 'src', 'data-preview-image'],
    'media': ['.slide-media-pane img', 'src'],
    'preview of a media': ['.slide-media-pane', 'data-preview-image'],
    'media behind the text': ['section.layout-media-behind', 'data-background-image'],
    'slide-background': ['section[data-background-image]:not(.layout-media-behind)', 'data-background-image'],
    'logo of the operator': ['.slide-brand__operator', 'src'],
  } as Record<string, [string, ...string[]]>)) {
    for (const attribute of attributes)
      await expect.soft(page.locator(`.reveal .slides ${selector}`), name).toHaveAttribute(attribute, name === 'media behind the text' ? /^data:image\/svg\+xml/ : /^blob:/)
  }
  expect(asked.filter(path => path.startsWith('/media/'))).toEqual([])
  expect(faults).toEqual([])
})

test('the « Insérer » menu opens inside a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openSandbox(page)
  // The buttons of the header show their icon alone, and keep their name.
  await expect(downloadButton(page)).toBeVisible()
  await expect(menu(page)).toBeVisible()
  await page.getByRole('button', { name: 'Insérer', exact: true }).click()
  await expect(page.getByPlaceholder('Rechercher par nom')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await chooseImages(page, PNG)
  await expect.poll(() => storedDeck(page)).toContain(PNG_SOURCE)
})

test('a file dropped while the editor loads leaves the page in place', async ({ page }) => {
  await interceptPageViews(page)
  // The browser never answers the request of the lock, which the editor waits for.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: { request: () => new Promise(() => {}) } })
  })
  await page.goto(FRENCH, { waitUntil: 'networkidle' })
  const drags = await recordDrags(page)
  await (await dragFile(page, page.getByRole('status'), fileURLToPath(new URL('../../../README.md', import.meta.url)))).drop()
  await expect.poll(async () => (await drags()).length).toBeGreaterThanOrEqual(1)
  expect(await drags()).not.toContain(false)
  expect(page.context().pages()).toHaveLength(1)
})

test('an image the sandbox refuses leaves the text as it is, and says why', async ({ page }) => {
  await openSandbox(page)
  for (const [file, reason] of [
    [{ ...PNG, name: 'photo.bmp', mimeType: 'image/bmp' }, 'Les formats d\'image acceptés sont PNG, JPG, WEBP, GIF, SVG, AVIF.'],
    [{ ...PNG, name: 'affiche.png', buffer: Buffer.concat([PNG.buffer, Buffer.alloc(11 * 2 ** 20)]) }, 'L\'image pèse 11 Mo'],
    [{ ...PNG, name: 'notes.png', buffer: Buffer.from('Des notes') }, 'n\'est pas une image lisible'],
    [{ ...PNG, name: 'abimee.png', buffer: PNG.buffer.subarray(0, 40) }, 'n\'est pas une image lisible'],
    [{ ...SVG, name: 'abimee.svg', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><g>') }, 'n\'est pas une image lisible'],
  ] as [ImageFile, string][]) {
    await chooseImages(page, file)
    await expect(notAdded(page, file.name)).toContainText(reason)
  }
  expect([await storedDeck(page), await keptImages(page)]).toEqual([null, []])

  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await chooseImages(page, PNG)
  await expect(notAdded(page, PNG.name)).toContainText('il n\'a plus assez de place')
  expect([await storedDeck(page), await keptImages(page)]).toEqual([null, []])
})

test('the first image asks the browser once to keep the data of the site', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.storage.persisted = async () => false
    navigator.storage.persist = async () => {
      localStorage.setItem('asked', `${localStorage.getItem('asked') ?? ''}x`)
      return false
    }
  })
  await openSandbox(page)
  expect(await page.evaluate(() => localStorage.getItem('asked'))).toBeNull()
  await chooseImages(page, PNG, SVG)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('asked'))).toBe('x')
  await page.reload()
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await chooseImages(page, PNG)
  await expect.poll(async () => (await storedDeck(page))!.split(PNG_SOURCE).length).toBe(3)
  expect(await page.evaluate(() => localStorage.getItem('asked'))).toBe('x')
})

test('an image taken out of the text comes back with Mod-z, and « Recommencer » deletes it', async ({ page }) => {
  await page.clock.install()
  await openSandbox(page, { deck: '# Un\n\nPremier\n' })
  await page.locator('.cm-line', { hasText: 'Premier' }).click()
  await page.keyboard.press('End')
  await chooseImages(page, PNG)
  await drawn(page, 'blob')
  await source(page).click()
  // The history joins the changes made within half a second.
  await page.clock.fastForward(600)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await expect.poll(() => storedDeck(page)).toBe('')
  expect(await keptImages(page)).toEqual([PNG_SOURCE])
  await page.keyboard.press('ControlOrMeta+z')
  await page.locator('.cm-line', { hasText: 'Premier' }).click()
  await drawn(page, 'blob')

  await menu(page).click()
  await page.getByRole('menuitem', { name: 'Recommencer' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Recommencer' }).click()
  await expect.poll(() => keptImages(page)).toEqual([])
  expect(await storedDeck(page)).toBe(EXAMPLE)
})

/** Two tabs of one browser on the sandbox: the first one writes. */
async function openTwoTabs(context: BrowserContext) {
  const first = await context.newPage()
  await openSandbox(first)
  const second = await context.newPage()
  await openSandbox(second)
  return { first, second }
}

test('one tab writes the deck, the other follows it and takes over once the first closes', async ({ context }) => {
  const { first, second } = await openTwoTabs(context)
  await expect(readOnly(second)).toBeVisible()
  await expect(readOnly(first)).toHaveCount(0)
  await menu(second).click()
  await expect(second.getByRole('menuitem', { name: 'Recommencer' })).toHaveAttribute('aria-disabled', 'true')
  await second.keyboard.press('Escape')

  // The help of a tab that reads shows the components, and inserts none.
  await second.getByRole('button', { name: 'Aide', exact: true }).click()
  await expect(second.getByRole('button', { name: /^Insérer / }).first()).toBeDisabled()
  await second.keyboard.press('Escape')

  await typeAtEnd(second, 'refusé')
  await typeAtEnd(first, 'Du premier onglet. ')
  await typeAtEnd(second, '')
  await expect(source(second)).toContainText('Du premier onglet.')
  await expect(source(second)).not.toContainText('refusé')

  await first.close()
  await expect(readOnly(second)).toHaveCount(0)
  await typeAtEnd(second, 'Puis du second.')
  expect(await storedDeck(second)).toBe(`${EXAMPLE}Du premier onglet. Puis du second.`)
})

test('a tab takes the writing from another, which gets it back once that tab closes', async ({ context }) => {
  const { first, second } = await openTwoTabs(context)
  await second.getByRole('button', { name: 'Écrire dans cet onglet' }).click()
  await expect(readOnly(second)).toHaveCount(0)
  await expect(readOnly(first)).toBeVisible()
  await typeAtEnd(first, 'refusé')
  await typeAtEnd(second, 'Du second onglet. ')
  expect(await storedDeck(first)).toBe(`${EXAMPLE}Du second onglet. `)
  await second.close()
  await expect(readOnly(first)).toHaveCount(0)
  await typeAtEnd(first, 'Puis du premier.')
  expect(await storedDeck(first)).toBe(`${EXAMPLE}Du second onglet. Puis du premier.`)
})

test('a tab that reads shows the image another adds, as a slide background too, and takes none itself', async ({ context }) => {
  const { first, second } = await openTwoTabs(context)
  await second.evaluate(() => addEventListener('dragover', event => Object.assign(globalThis, { effect: event.dataTransfer!.dropEffect })))
  const refused = await dragFile(second, second.locator('.cm-line', { hasText: 'Le parcours' }), fileURLToPath(new URL('../../../public/images/placeholder.svg', import.meta.url)))
  await expect(second.locator('.cm-dropCursor')).toHaveCSS('display', 'none')
  expect(await second.evaluate(() => (globalThis as unknown as { effect: string }).effect)).toBe('none')
  await refused.drop()
  await bringImage(second, 'paste', SVG)
  await typeAtEnd(first, '\n---\n\n### Le fond\n\n')
  await chooseImages(first, PNG)
  await expect.poll(() => storedDeck(first)).toContain(PNG_SOURCE)
  await typeAtEnd(first, `\n:slide-background{image="${PNG_SOURCE}"}\n`)
  await second.locator('.cm-line', { hasText: 'Le fond' }).click()
  await expect(slide(second)).toContainText('Le fond')
  await expect(second.locator('.reveal .backgrounds .present .slide-background-content').last()).toHaveCSS('background-image', /^url\("blob:/)
  expect(await keptImages(second)).toEqual([PNG_SOURCE])
  expect(faults).toEqual([])
})

test('an image being added when another tab takes the writing stays out of the text, and says so', async ({ context }) => {
  const { first, second } = await openTwoTabs(context)
  // The decoding waits for the other tab.
  await first.evaluate(() => {
    const decode = globalThis.createImageBitmap
    globalThis.createImageBitmap = (async (image: Blob) => {
      await new Promise(resolve => Object.assign(globalThis, { goOn: resolve }))
      return decode(image)
    }) as typeof createImageBitmap
  })
  await chooseImages(first, PNG)
  await first.waitForFunction(() => 'goOn' in globalThis)
  await second.getByRole('button', { name: 'Écrire dans cet onglet' }).click()
  await expect(readOnly(first)).toBeVisible()
  await chooseImages(second, SVG)
  await expect.poll(() => storedDeck(second)).toContain(SVG_SOURCE)
  await first.evaluate(() => (globalThis as unknown as { goOn: () => void }).goOn())
  await expect(notAdded(first, PNG.name)).toContainText('lecture seule')
  const deck = await storedDeck(second)
  expect(deck).not.toContain(PNG_SOURCE)
  expect(await keptImages(second)).toContain(SVG_SOURCE)
  // The tab that lost the writing shows the image of the other.
  await first.locator('.cm-line', { hasText: SVG_SOURCE }).click()
  await drawn(first, 'data')
})

test('a text the browser refused stays on screen when another tab writes, and Mod-z brings it back after this tab takes over', async ({ context }) => {
  await context.clock.install()
  const { first, second } = await openTwoTabs(context)
  await first.evaluate(() => {
    const kept = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      Storage.prototype.setItem = kept
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await typeAtEnd(first, 'X')
  await second.getByRole('button', { name: 'Écrire dans cet onglet' }).click()
  const refused = first.getByText('Téléchargez-le avant d\'écrire ici')
  await expect(refused).toBeVisible()
  await typeAtEnd(second, 'Du second onglet.')
  await expect(first.locator('.cm-line').last()).toHaveText('X')
  // The history joins the changes made within half a second.
  await context.clock.fastForward(600)
  await second.close()
  await expect(refused).toBeVisible()

  await first.getByRole('button', { name: 'Écrire dans cet onglet' }).click()
  await expect(refused).toHaveCount(0)
  await expect(first.locator('.cm-line').last()).toHaveText('Du second onglet.')
  await source(first).click()
  await first.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => storedDeck(first)).toBe(`${EXAMPLE}X`)
})

test('a tab that takes over brings back with Mod-z no deck that another tab replaced', async ({ context }) => {
  const { first, second } = await openTwoTabs(context)
  await typeAtEnd(first, 'Mon texte. ')
  await expect.poll(() => second.evaluate(() => localStorage.getItem('vignettes:sandbox:deck'))).toContain('Mon texte.')
  await menu(first).click()
  await first.getByRole('menuitem', { name: 'Recommencer' }).click()
  await first.getByRole('dialog').getByRole('button', { name: 'Recommencer' }).click()
  expect(await storedDeck(first)).toBe(EXAMPLE)
  await first.close()
  await expect(readOnly(second)).toHaveCount(0)
  await source(second).click()
  await second.keyboard.press('ControlOrMeta+z')
  await typeAtEnd(second, 'Après.')
  expect(await storedDeck(second)).toBe(`${EXAMPLE}Après.`)
})

test('« Recommencer » puts the example back after a confirmation, with an empty undo history', async ({ page }) => {
  await openSandbox(page, { deck: '---\ntitle: "Mon texte"\n---\n\n# Mon texte\n' })
  const confirmation = page.getByRole('dialog', { name: 'Remettre l\'exemple ?' })
  const restart = async () => {
    await menu(page).click()
    await page.getByRole('menuitem', { name: 'Recommencer' }).click()
  }
  await typeAtEnd(page, 'Une ligne')
  await restart()
  await confirmation.getByRole('button', { name: 'Annuler' }).click()
  await expect(source(page)).toContainText('Mon texte')
  await restart()
  await confirmation.getByRole('button', { name: 'Recommencer' }).click()
  await expect(source(page)).toContainText('La randonnée')
  expect(await storedDeck(page)).toBe(EXAMPLE)
  await expect(menu(page)).toBeFocused()
  await expect(page.locator('p[aria-live]', { hasText: 'L\'exemple a été remis.' })).toHaveCount(1)

  await source(page).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(source(page)).not.toContainText('Mon texte')
  expect(await storedDeck(page)).toBe(EXAMPLE)
})

test('the archive downloaded before « Recommencer » puts the deck back with its images and its origin', async ({ page }) => {
  await openSandbox(page, { deck: '# Un\n' })
  const origin = { instance: 'https://slides.example', slug: 'randonnee', published: 'a'.repeat(64) }
  const raw = `---\ntitle: "Sortie"\n---\n\n# Sortie\n\n![Photo](${PNG_SOURCE})\n\n---\n\n### Plan\n\n![Plan](${SVG_SOURCE})\n`
  // As the studio writes it.
  const images = [{ name: PNG_SOURCE.slice('/media/'.length), data: new Uint8Array(PNG.buffer) }, { name: SVG_SOURCE.slice('/media/'.length), data: new Uint8Array(SVG.buffer) }]
  const archive = writeDeckArchive(deckArchiveEntries({ slug: 'randonnee', raw, images, origin }))
  await openDeck(page, 'randonnee.zip', archive)
  await expect(source(page)).toContainText('Sortie')
  await drawn(page, 'blob')
  expect([await storedDeck(page), await keptImages(page)]).toEqual([raw, [PNG_SOURCE, SVG_SOURCE].sort()])
  // The undo history is that of the new deck.
  await source(page).click()
  await page.keyboard.press('ControlOrMeta+z')
  expect(await storedDeck(page)).toBe(raw)

  await page.reload()
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
  await menu(page).click()
  await page.getByRole('menuitem', { name: 'Recommencer' }).click()
  const confirmation = page.getByRole('dialog', { name: 'Remettre l\'exemple ?' })
  const file = await downloadBy(page, confirmation.getByRole('button', { name: 'Télécharger ma présentation' }))
  expect([file.name, await readDeckArchive(file.bytes)]).toEqual(['randonnee.zip', await readDeckArchive(archive)])
  await expect(confirmation).toContainText('vérifiez que votre navigateur a enregistré « randonnee.zip »')
  expect(await storedDeck(page)).toBe(raw)
  await confirmation.getByRole('button', { name: 'Recommencer' }).click()
  await expect.poll(() => keptImages(page)).toEqual([])
  expect([await storedDeck(page), await page.evaluate(() => localStorage.getItem('vignettes:sandbox:origin'))]).toEqual([EXAMPLE, null])

  await chooseDeck(page, file.name, file.bytes)
  await drawn(page, 'blob')
  expect(await readDeckArchive((await downloadDeck(page)).bytes)).toMatchObject({ description: { origin } })
  // A .md has no origin, and the earlier images leave with their deck.
  await openDeck(page, 'notes.md', `# Notes\n\n![](${SVG_SOURCE})\n\n![](photos/plage.jpg)\n`)
  await expect(notice(page, 'Une image de « notes.md » n\'a pas été trouvée')).toContainText('photos/plage.jpg')
  await drawn(page, 'data')
  await expect.poll(() => keptImages(page)).toEqual([SVG_SOURCE])
  expect(await readDeckArchive((await downloadDeck(page)).bytes)).toMatchObject({ slug: 'presentation', description: { format: 1 } })
  // The browser asks no one for the image the page has not.
  expect(new Set(faults)).toEqual(new Set(['Not allowed to load local resource: blob:absent/photos/plage.jpg']))
})

test('a file opens at once in the place of an untouched example, and after a confirmation once something of the person is there', async ({ page }) => {
  await page.clock.install()
  const restart = async () => {
    await menu(page).click()
    const entry = page.getByRole('menuitem', { name: 'Recommencer' })
    const disabled = await entry.getAttribute('aria-disabled')
    await page.keyboard.press('Escape')
    return disabled === 'true' ? 'inactive' : 'active'
  }
  await openSandbox(page)
  expect(await restart()).toBe('inactive')
  await chooseDeck(page, 'notes.md', '# Notes\n')
  await expect.poll(() => storedDeck(page)).toBe('# Notes\n')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The example of the other language, kept by the browser.
  await openSandbox(page, { deck: read('../../../site/app/sandbox/example.en.md') })
  await menu(page).click()
  await page.getByRole('menuitem', { name: 'Recommencer' }).click()
  await expect.poll(() => storedDeck(page)).toBe(EXAMPLE)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // From the first change, until the text is the example again.
  await typeAtEnd(page, 'X')
  expect(await restart()).toBe('active')
  await chooseDeck(page, 'autre.md', '# Autre\n')
  await opening(page, 'autre.md').getByRole('button', { name: 'Annuler' }).click()
  expect(await storedDeck(page)).toBe(`${EXAMPLE}X`)
  await source(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Backspace')
  await expect.poll(() => storedDeck(page)).toBe(EXAMPLE)
  expect(await restart()).toBe('inactive')

  // An image of the person stays for an undo when the text is the example again.
  // The history joins the changes made within half a second.
  await page.clock.fastForward(600)
  await chooseImages(page, PNG)
  await expect.poll(() => storedDeck(page)).toContain(PNG_SOURCE)
  await source(page).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => storedDeck(page)).toBe(EXAMPLE)
  expect(await restart()).toBe('active')
  await chooseDeck(page, 'autre.md', '# Autre\n')
  await opening(page, 'autre.md').getByRole('button', { name: 'Ouvrir le fichier' }).click()
  await expect.poll(() => storedDeck(page)).toBe('# Autre\n')

  // An example that came in an archive has an origin.
  const origin = { instance: 'https://slides.example', slug: 'randonnee', published: null }
  await openDeck(page, 'randonnee.zip', writeDeckArchive(deckArchiveEntries({ slug: 'randonnee', raw: EXAMPLE, images: [], origin })))
  expect([await storedDeck(page), await restart()]).toEqual([EXAMPLE, 'active'])
  await openDeck(page, 'autre.md', '# Autre\n')
  await expect.poll(() => storedDeck(page)).toBe('# Autre\n')
})

test('a file asks before it replaces an example that the browser refused to keep', async ({ page }) => {
  await openSandbox(page)
  await typeAtEnd(page, 'X')
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await page.keyboard.press('Backspace')
  await expect(page.getByText('Ce navigateur n\'a pas enregistré')).toBeVisible()
  await chooseDeck(page, 'autre.md', '# Autre\n')
  await expect(opening(page, 'autre.md')).toBeVisible()
})

test('a file that opens at once takes the place of the text it found, with nothing typed meanwhile', async ({ page }) => {
  await openSandbox(page)
  await page.evaluate(() => {
    const decode = globalThis.createImageBitmap
    globalThis.createImageBitmap = (async (image: Blob) => {
      await new Promise(resolve => Object.assign(globalThis, { goOn: resolve }))
      return decode(image)
    }) as typeof createImageBitmap
  })
  const raw = `![](${PNG_SOURCE})`
  await chooseDeck(page, 'deux.zip', writeDeckArchive(deckArchiveEntries({ slug: 'deux', raw, images: [{ name: PNG_SOURCE.slice('/media/'.length), data: new Uint8Array(PNG.buffer) }] })))
  await page.waitForFunction(() => 'goOn' in globalThis)
  await typeAtEnd(page, 'Perdu')
  expect([await storedDeck(page), await source(page).getAttribute('aria-readonly')]).toEqual([null, 'true'])
  await page.evaluate(() => (globalThis as unknown as { goOn: () => void }).goOn())
  await expect.poll(() => storedDeck(page)).toBe(raw)
  await typeAtEnd(page, ' Écrit')
  expect(await storedDeck(page)).toBe(`${raw} Écrit`)
})

test('a file that is not opened leaves the deck, its images and its undo history as they are', async ({ page }) => {
  await openSandbox(page, { deck: '# Un\n\nPremier\n' })
  await page.locator('.cm-line', { hasText: 'Premier' }).click()
  await chooseImages(page, PNG)
  await drawn(page, 'blob')
  const deck = await storedDeck(page)
  const kept = async () => [await storedDeck(page), await keptImages(page)]
  const zip = (...entries: [string, string | Uint8Array][]) => writeDeckArchive(entries.map(([path, data]) => ({ path, data: typeof data === 'string' ? new TextEncoder().encode(data) : data })))
  for (const [name, content, reason] of [
    ['latin1.md', new Uint8Array([0x23, 0x20, 0xE9]), 'n\'est pas enregistrée en UTF-8'],
    ['long.md', 'x'.repeat(100_001), 'dépasse 100\u202F000 caractères'],
    ['faux.zip', 'Des notes', 'n\'est pas une archive .zip lisible'],
    ['chemin.zip', zip(['../un.md', '# Deux']), 'Le nom « ../un.md » de l\'archive est refusé'],
    ['bombe.zip', zip(['un.md', '\n'.repeat(80 * 2 ** 20)]), 'trop lourd une fois décompressé'],
    ['image.zip', zip(['un.md', '# Deux'], ['vignettes.json', '{"format":1}'], [`media/${'0'.repeat(32)}.png`, 'x']), 'ne correspond pas à son nom'],
  ] as [string, string | Uint8Array, string][]) {
    await openDeck(page, name, content)
    await expect(notice(page, `« ${name} » n'a pas été ouvert`)).toContainText(reason)
  }
  // A file of another type is refused before the question.
  await chooseDeck(page, 'notes.pdf', '%PDF')
  await expect(notice(page, '« notes.pdf » n\'a pas été ouvert')).toContainText('ouvre un fichier .md, .markdown ou .zip')
  expect(await kept()).toEqual([deck, [PNG_SOURCE]])

  // The person gives the opening up.
  await chooseDeck(page, 'autre.md', '# Autre\n')
  await opening(page, 'autre.md').getByRole('button', { name: 'Annuler' }).click()
  expect(await kept()).toEqual([deck, [PNG_SOURCE]])

  // The browser runs out of room once it has the new image, then at the image itself.
  const archive = writeDeckArchive(deckArchiveEntries({ slug: 'deux', raw: `![](${SVG_SOURCE})`, images: [{ name: SVG_SOURCE.slice('/media/'.length), data: new Uint8Array(SVG.buffer) }] }))
  await page.evaluate(() => {
    const { setItem } = Storage.prototype
    Storage.prototype.setItem = function (name, value) {
      if (value.includes('.svg'))
        throw new DOMException('full', 'QuotaExceededError')
      setItem.call(this, name, value)
    }
  })
  await openDeck(page, 'deux.zip', archive)
  await expect(notice(page, '« deux.zip » n\'a pas été ouvert')).toContainText('il n\'a plus assez de place')
  expect(await kept()).toEqual([deck, [PNG_SOURCE]])
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await openDeck(page, 'deux.zip', archive)
  await expect(notice(page, '« deux.zip » n\'a pas été ouvert')).toBeVisible()
  expect(await kept()).toEqual([deck, [PNG_SOURCE]])
  await source(page).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => storedDeck(page)).toBe('# Un\n\nPremier\n')
  expect(faults).toEqual([])
})

test('a file being opened when another tab takes the writing leaves the deck of that tab', async ({ context }) => {
  const { first, second } = await openTwoTabs(context)
  await first.evaluate(() => {
    const decode = globalThis.createImageBitmap
    globalThis.createImageBitmap = (async (image: Blob) => {
      await new Promise(resolve => Object.assign(globalThis, { goOn: resolve }))
      return decode(image)
    }) as typeof createImageBitmap
  })
  await typeAtEnd(first, 'Du premier onglet. ')
  const archive = writeDeckArchive(deckArchiveEntries({ slug: 'deux', raw: `![](${PNG_SOURCE})`, images: [{ name: PNG_SOURCE.slice('/media/'.length), data: new Uint8Array(PNG.buffer) }] }))
  await chooseDeck(first, 'deux.zip', archive)
  await opening(first, 'deux.zip').getByRole('button', { name: 'Ouvrir le fichier' }).click()
  await first.waitForFunction(() => 'goOn' in globalThis)
  // The window stays while the file opens.
  await first.keyboard.press('Escape')
  await expect(opening(first, 'deux.zip').getByRole('button', { name: 'Annuler' })).toBeDisabled()
  await second.getByRole('button', { name: 'Écrire dans cet onglet' }).click()
  await typeAtEnd(second, 'Du second onglet.')
  await first.evaluate(() => (globalThis as unknown as { goOn: () => void }).goOn())
  await expect(notice(first, '« deux.zip » n\'a pas été ouvert')).toContainText('un autre onglet a repris la présentation')
  await expect(readOnly(first)).toBeVisible()
  expect([await storedDeck(second), await keptImages(second)]).toEqual([`${EXAMPLE}Du premier onglet. Du second onglet.`, []])

  // A tab that reads downloads the deck, and opens none.
  await menu(first).click()
  await expect(first.getByRole('menuitem', { name: 'Ouvrir un fichier' })).toHaveAttribute('aria-disabled', 'true')
  await first.keyboard.press('Escape')
  expect(Buffer.from((await downloadDeck(first)).bytes).toString()).toBe(`${EXAMPLE}Du premier onglet. Du second onglet.`)
})

test('the question about a file closes when another tab takes the writing', async ({ context }) => {
  const { first, second } = await openTwoTabs(context)
  await typeAtEnd(first, 'Du premier onglet. ')
  // One more file, whose chooser stays open meanwhile.
  const chooser = first.waitForEvent('filechooser')
  await menu(first).click()
  await first.getByRole('menuitem', { name: 'Ouvrir un fichier' }).click()
  const later = await chooser
  await chooseDeck(first, 'autre.md', '# Autre\n')
  await expect(opening(first, 'autre.md')).toBeVisible()
  await second.getByRole('button', { name: 'Écrire dans cet onglet' }).click()
  await typeAtEnd(second, 'Du second onglet.')
  await expect(opening(first, 'autre.md')).toHaveCount(0)
  await later.setFiles({ name: 'plus-tard.md', mimeType: 'text/markdown', buffer: Buffer.from('# Plus tard\n') })
  await expect(notice(first, '« plus-tard.md » n\'a pas été ouvert')).toContainText('lecture seule')
  await second.close()
  await expect(readOnly(first)).toHaveCount(0)
  await expect(first.getByRole('dialog')).toHaveCount(0)
  expect(await storedDeck(first)).toBe(`${EXAMPLE}Du premier onglet. Du second onglet.`)
})

test('a deck downloaded without an image that the browser lost says so', async ({ page }) => {
  await openSandbox(page, { deck: `# Un\n\n![](${PNG_SOURCE})\n` })
  const file = await downloadDeck(page)
  expect([file.name, Buffer.from(file.bytes).toString()]).toEqual(['presentation.md', `# Un\n\n![](${PNG_SOURCE})\n`])
  await expect(notice(page, 'Une image manque dans « presentation.md »')).toContainText(PNG_SOURCE)
})

test('a download and an opening that fail say so, and leave the deck', async ({ page }) => {
  const sent = await openSandbox(page, { deck: '# Un\n' })
  await page.evaluate(() => {
    URL.createObjectURL = () => {
      throw new Error('no address')
    }
    Object.defineProperty(File.prototype, 'size', {
      get() {
        throw new Error('no size')
      },
    })
  })
  await downloadButton(page).click()
  await expect(notice(page, 'La présentation n\'a pas été téléchargée')).toContainText('copiez le texte')
  await openDeck(page, 'autre.md', '# Autre\n')
  await expect(notice(page, '« autre.md » n\'a pas été ouvert')).toContainText('Une erreur inattendue s\'est produite. Votre présentation n\'a pas changé.')
  expect([await storedDeck(page), sent.filter(({ payload }) => payload.name)]).toEqual(['# Un\n', []])
})

test('a deck file dropped on the text, the slide or the header opens after the same confirmation', async ({ page }, testInfo) => {
  await openSandbox(page, { deck: `${EXAMPLE}Ma ligne` })
  const file = testInfo.outputPath('notes.md')
  writeFileSync(file, '# Notes\n')
  const drop = page.getByText('Déposez le fichier pour l\'ouvrir')
  for (const target of [page.locator('.cm-line', { hasText: 'La vue depuis' }), page.getByRole('group', { name: 'Diapositive' }), page.getByRole('heading', { name: 'Bac à sable' })]) {
    const dragged = await dragFile(page, target, file)
    await expect(drop).toBeVisible()
    await dragged.drop()
    await expect(drop).toHaveCount(0)
    await opening(page, 'notes.md').getByRole('button', { name: 'Annuler' }).click()
    expect(await storedDeck(page)).toBe(`${EXAMPLE}Ma ligne`)
  }
  await (await dragFile(page, page.locator('.cm-line', { hasText: 'La vue depuis' }), file)).drop()
  await opening(page, 'notes.md').getByRole('button', { name: 'Ouvrir le fichier' }).click()
  await expect.poll(() => storedDeck(page)).toBe('# Notes\n')
  expect(page.context().pages()).toHaveLength(1)
})

test('an icon outside Remix in a deck of an unknown theme draws nothing and is reported', async ({ page }) => {
  await openSandbox(page, { deck: fixture('icones-theme-inconnu') })
  await page.locator('.cm-line', { hasText: 'Remix :i' }).click()
  await expect(slide(page)).toContainText('Material')
  await expect(slide(page).locator('p svg')).toHaveCount(1)
  await expect(page.getByRole('list', { name: 'Problèmes dans le texte' })).toContainText('icône « mdi:home » hors du thème')
  // The page asks the site for no stylesheet of a theme it does not hold.
  expect(faults).toEqual([])
})

test('a code block of each language takes the classes of its roles', async ({ page }) => {
  await openSandbox(page, { deck: fixture('coloration') })
  for (const lang of DECK_HIGHLIGHT.langs)
    await expect(page.locator(`.reveal .slides pre.language-${lang} [class^="code-"]`).first(), lang).toBeAttached()
  expect(faults).toEqual([])
})

for (const deck of ['composants', 'mise-en-page', 'diapositives-sans-titre']) {
  test(`the slides of ${deck} off the screen keep the display they have in the studio`, async ({ page }) => {
    await openSandbox(page, { deck: fixture(deck) })
    expect(await slideDisplays(page.locator('.reveal'))).toMatchSnapshot(`deck-displays-${deck}.json`)
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`in ${colorScheme} mode`, () => {
    test.use({ colorScheme })

    test('a slide of the presentation takes the computed styles of the deck page', async ({ page }) => {
      await openSandbox(page, { path: `${PRESENTER}#/1`, deck: fixture('styles-du-deck') })
      await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${colorScheme}\\b`))
      expect(await slideStyles(page.locator('.reveal'))).toMatchSnapshot('deck-styles.json')
    })

    test('a slide of the preview takes the computed styles of the deck page', async ({ page }) => {
      await openSandbox(page, { deck: fixture('styles-du-deck') })
      await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${colorScheme}\\b`))
      await page.locator('.cm-line', { hasText: 'Un paragraphe avec' }).click()
      await expect(slide(page).locator('table')).toBeVisible()
      expect(await slideStyles(page.locator('.reveal'))).toMatchSnapshot('deck-styles.json')
    })
  })
}

test('entering or leaving the sandbox loads a new document', async ({ page }) => {
  const policy = page.locator('meta[http-equiv="Content-Security-Policy"]')
  await openSandbox(page)
  await page.getByRole('link', { name: 'Accueil de Vignettes' }).click()
  await expect(page).toHaveURL(/\/fr$/)
  await expect(policy).toHaveCount(0)

  // The router of the site, as a link of one of its pages calls it.
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => {
    const root = document.querySelector('#__nuxt') as unknown as { __vue_app__: { $nuxt: { $router: { push: (path: string) => void } } } }
    root.__vue_app__.$nuxt.$router.push('/fr/bac-a-sable')
  })
  await expect(source(page)).toContainText('La randonnée')
  await expect(policy).toHaveCount(1)
})

test('the header, the landing page and the first tutorial lead to the sandbox, and load nothing of it', async ({ page, baseURL }) => {
  await interceptPageViews(page)
  const loaded: Promise<string>[] = []
  page.on('response', response => response.url().startsWith(`${baseURL}/_nuxt/`) && loaded.push(response.text().catch(() => '')))
  const banner = page.getByRole('banner')
  const tutorial = '/fr/docs/getting-started/first-presentation'
  for (const [path, link] of [
    ['/fr', () => banner.getByRole('link', { name: 'Bac à sable' })],
    ['/fr', () => page.getByRole('main').getByRole('link', { name: 'Essayer' })],
    [tutorial, () => page.getByRole('main').getByRole('link', { name: 'bac à sable', exact: true })],
  ] as const) {
    await gotoHydrated(page, path)
    await expect(link()).toBeInViewport()
    await page.waitForLoadState('networkidle')
    expect((await Promise.all(loaded.splice(0))).filter(text => text.includes('vignettes:sandbox')), path).toEqual([])
    await link().click()
    await expect(source(page)).toContainText('La randonnée')
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1)
    await page.waitForLoadState('networkidle')
    loaded.length = 0
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await gotoHydrated(page, '/en')
  await expect(banner.getByRole('link', { name: 'Playground' })).toBeHidden()
  await banner.getByRole('button', { name: /menu/i }).click()
  await page.getByRole('dialog').getByRole('link', { name: 'Playground' }).click()
  await expect(source(page)).toContainText('The team hike')
})

/** Opens the presentation from the editor. */
async function present(page: Page) {
  const opened = page.context().waitForEvent('page')
  await page.getByRole('link', { name: 'Présenter' }).click()
  const presentation = await opened
  await expect(presentation.locator('.reveal')).toHaveClass(/\bready\b/)
  return presentation
}
/** The commands of the presentation, unfolded. */
async function command(page: Page, name: string) {
  await page.getByRole('toolbar').hover()
  return page.getByRole('toolbar').getByRole('button', { name })
}
/** Notes the print dialogs that a page opens, in place of showing them. */
function notePrints(context: BrowserContext) {
  return context.addInitScript(() => {
    window.print = () => Object.assign(globalThis, { printed: true })
  })
}
const printed = (page: Page) => page.evaluate(() => 'printed' in globalThis)
/** Makes the browser refuse what this tab writes from then on. */
function fillStorage(page: Page) {
  return page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
}
const olderText = (page: Page) => page.getByText('cette présentation montre un texte plus ancien')

test('« Présenter » opens the slide under the caret with the last key typed, and E goes back to the editor at the slide on screen', async ({ page }) => {
  await openSandbox(page)
  await typeAtEnd(page, '\n---\n\n### Écrit juste avant\n')
  const presentation = await present(page)
  await expect(presentation).toHaveTitle('La randonnée de l\'équipe')
  await expect(slide(presentation)).toContainText('Écrit juste avant')
  // Its address opens the deck of each person: the bar gives no link to send.
  await expect(presentation.getByRole('button', { name: 'Copier le lien de cette diapositive', includeHidden: true })).toHaveCount(0)
  await presentation.keyboard.press('ArrowLeft')
  await expect(slide(presentation)).toContainText('À décider cette semaine')
  const closed = presentation.waitForEvent('close')
  await presentation.keyboard.press('e').catch(() => {})
  await closed
  await expect(slide(page)).toContainText('À décider cette semaine')
  await expect(notice(page, 'Ouvert sur la diapositive 6 sur 7')).toBeVisible()
  await expect(page.locator('.cm-activeLine')).toContainText('À décider cette semaine')
  expect(faults).toEqual([])
})

test('« Modifier » finds the slide in a text that gained one before it, and leaves the caret when the slide left', async ({ page }) => {
  await openSandbox(page, { deck: '# Un\n\n---\n\n### Deux\n\nTexte\n\n---\n\n### Trois\n' })
  for (const [change, shown, line] of [
    ['# Avant\n\n---\n\n', 'Deux', '### Deux'],
    ['x', 'Avant', 'x# Avant'],
  ] as const) {
    await page.locator('.cm-line', { hasText: shown }).click()
    await expect(slide(page)).toContainText(shown)
    const presentation = await present(page)
    await expect(slide(presentation)).toContainText(shown)
    await source(page).click()
    await page.keyboard.press('ControlOrMeta+Home')
    await page.keyboard.type(change)
    await expect(presentation.getByRole('button', { name: 'Recharger la présentation', includeHidden: true })).toBeAttached()
    const closed = presentation.waitForEvent('close')
    await presentation.keyboard.press('e').catch(() => {})
    await closed
    await expect(page.locator('.cm-activeLine')).toHaveText(line)
  }
})

test('without an open editor, « Modifier » opens it in the same tab at the slide on screen', async ({ page }) => {
  await openSandbox(page, { path: `${PRESENTER}#/2` })
  await page.keyboard.press('e')
  await expect(page).toHaveURL(`${FRENCH}#/2/0`)
  await expect(notice(page, 'Ouvert sur la diapositive 3 sur 6')).toBeVisible()
  await expect(readOnly(page)).toHaveCount(0)
  expect(faults).toEqual([])
})

test('the presentation opens on a first visit in each language, with a speaker view that breaks no rule of the policy', async ({ page }) => {
  for (const [path, title, next, later] of [[PRESENTER, 'La randonnée', 'Le parcours', 'La journée'], ['/en/playground/presenter', 'The team hike', 'The route', 'The day']] as const) {
    await openSandbox(page, { path })
    await expect(slide(page)).toContainText(title)
    const opened = page.context().waitForEvent('page')
    await page.keyboard.press('s')
    const speaker = await opened
    const [current, upcoming] = [speaker.frameLocator('#current-slide iframe'), speaker.frameLocator('#upcoming-slide iframe')]
    await expect(upcoming.locator('section.present')).toContainText(next)
    await page.keyboard.press('ArrowRight')
    await expect(current.locator('section.present')).toContainText(next)
    await expect(upcoming.locator('section.present')).toContainText(later)
    await expect(current.getByRole('toolbar')).toHaveCount(0)
    await speaker.close()
  }
  expect(faults).toEqual([])
})

test('no style rule of the presentation reaches every element under a `:has()`', async ({ page }) => {
  await openSandbox(page, { path: PRESENTER })
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  expect(await wideHasSelectors(page)).toEqual([])
})

test('an editor that goes to the presentation in its own tab leaves the writing to another tab', async ({ context }) => {
  const [first, second] = [await context.newPage(), await context.newPage()]
  await openSandbox(first)
  await openSandbox(second)
  await expect(readOnly(second)).toBeVisible()
  await first.evaluate((path) => {
    const root = document.querySelector('#__nuxt') as unknown as { __vue_app__: { $nuxt: { $router: { push: (path: string) => void } } } }
    root.__vue_app__.$nuxt.$router.push(path)
  }, PRESENTER)
  await expect(first.getByRole('toolbar')).toBeAttached()
  await expect(readOnly(second)).toHaveCount(0)
  await first.goBack()
  await expect(readOnly(first)).toBeVisible()
  await second.close()
  await expect(readOnly(first)).toHaveCount(0)
  expect(faults).toEqual([])
})

test('the images of the person show in the presentation, in the print view and in the PowerPoint file', async ({ page }) => {
  await notePrints(page.context())
  await openSandbox(page)
  await page.locator('.cm-line', { hasText: 'huit' }).click()
  await chooseImages(page, PNG, SVG)
  await expect.poll(() => keptImages(page)).toHaveLength(2)
  const asked: string[] = []
  page.on('request', request => asked.push(new URL(request.url()).pathname))
  await openSandbox(page, { path: PRESENTER, deck: fixture('images-du-bac-a-sable').replaceAll('/images/placeholder-dark.svg', SVG_SOURCE).replaceAll('/images/placeholder.svg', PNG_SOURCE) })
  const { name, bytes } = await downloadBy(page, await command(page, 'Exporter en PowerPoint'))
  expect(name).toBe('images-du-bac-a-sable.pptx')
  // The zip names its entries in clear: an image of the deck by slide, six in all, and the three of the bloc marque, Marianne, the motto and the logo; the portrait and the shot of a frame stay apart.
  const entries = new Set(Buffer.from(bytes).toString('latin1').match(/ppt\/media\/image-\d+-\d+\.png/g))
  expect(entries.size).toBe(9)

  await (await command(page, 'Imprimer ou exporter en PDF')).click()
  await page.waitForURL(url => url.searchParams.has('print-pdf'))
  await expect.poll(() => printed(page)).toBe(true)
  for (const image of await page.locator('.pdf-page img[src^="blob:"], .pdf-page img[src^="data:"]').all())
    await expect(image).toHaveJSProperty('complete', true)
  const pages = await page.locator('.pdf-page').count()
  const pdf = await page.pdf({ preferCSSPageSize: true })
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(pages)
  const backgrounds = await page.locator('.pdf-page .slide-background-content').evaluateAll(elements => elements.map(element => getComputedStyle(element).backgroundImage).filter(image => image !== 'none').map(image => image.slice(0, 10)))
  expect(backgrounds.sort()).toEqual(['url("blob:', 'url("data:'])
  expect(asked.filter(path => path.startsWith('/media/'))).toEqual([])
  expect(faults).toEqual([])
})

test('a presentation left open keeps its slides while the editor changes, and offers to load the new text', async ({ page }) => {
  await openSandbox(page)
  const presentation = await present(page)
  const reload = presentation.getByRole('button', { name: 'Recharger la présentation', includeHidden: true })
  await typeAtEnd(page, '\n---\n\n### Ajoutée pendant\n')
  await expect(reload).toBeAttached()
  await expect(presentation.locator('.slides')).not.toContainText('Ajoutée pendant')
  await (await command(presentation, 'Recharger la présentation')).click()
  await expect(presentation.locator('.slides')).toContainText('Ajoutée pendant')
  await expect(reload).toHaveCount(0)
  expect(faults).toEqual([])
})

test('a text the browser refused to keep is told in the presentation, and not printed', async ({ page }) => {
  await notePrints(page.context())
  await openSandbox(page)
  await typeAtEnd(page, 'Gardée')
  const open = await present(page)
  await fillStorage(page)
  await typeAtEnd(page, 'Refusée')
  // Nothing comes over the slides of a presentation under way.
  await expect(open.getByRole('button', { name: 'Recharger la présentation', includeHidden: true })).toBeAttached()
  await expect(olderText(open)).toHaveCount(0)

  const presentation = await present(page)
  await expect(olderText(presentation)).toBeVisible()
  await expect(presentation.locator('.slides')).toContainText('Gardée')
  await expect(presentation.locator('.slides')).not.toContainText('Refusée')
  const files: string[] = []
  presentation.on('download', file => files.push(file.suggestedFilename()))
  for (const name of ['Exporter en PowerPoint', 'Imprimer ou exporter en PDF']) {
    await (await command(presentation, name)).click()
    await expect(notice(presentation, 'n\'a pas enregistré vos dernières modifications')).toContainText('Le fichier contiendrait un texte plus ancien')
    await notice(presentation, 'n\'a pas enregistré').getByRole('button', { name: 'Fermer' }).click()
    await expect(notice(presentation, 'n\'a pas enregistré')).toHaveCount(0)
  }
  // The print view of an address kept, or opened by hand.
  await presentation.goto(`${PRESENTER}?print-pdf`)
  await expect(presentation.getByText('Le fichier contiendrait un texte plus ancien')).toBeVisible()
  // No state of the page says that the print dialog will not open: the test gives it a second.
  await presentation.waitForTimeout(1000)
  expect([await printed(presentation), files]).toEqual([false, []])
  await presentation.getByRole('link', { name: 'Revenir à la présentation' }).click()
  await expect(olderText(presentation)).toBeVisible()
  await presentation.getByRole('button', { name: 'Fermer' }).click()
  await expect(olderText(presentation)).toHaveCount(0)
  expect(faults).toEqual([])
})

test.describe('in a browser that does not print the decks', () => {
  test.use({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0' })

  test('the print view names the browsers that do, opens no print dialog and counts no export', async ({ page }) => {
    await notePrints(page.context())
    const sent = await openSandbox(page)
    const presentation = await present(page)
    await (await command(presentation, 'Imprimer ou exporter en PDF')).click()
    await presentation.waitForURL(url => url.searchParams.has('print-pdf'))
    await expect(presentation.getByText('L’export PDF fonctionne dans Chrome, Edge ou Brave')).toBeVisible()
    await expect(presentation.getByText('ouvrez le fichier dans le bac à sable avec l\'un de ces navigateurs')).toBeVisible()
    expect(await printed(presentation)).toBe(false)
    expect(sent.filter(({ payload }) => payload.name === 'sandbox-exported')).toEqual([])
  })
})

test('an export names the errors of the deck and waits for the confirmation', async ({ page }) => {
  await notePrints(page.context())
  const exported: string[] = []
  page.on('download', file => exported.push(file.suggestedFilename()))
  await openSandbox(page, { path: PRESENTER, deck: '---\ntitle: "Bilan"\nlang: fr\n---\n\n# Bilan\n\n---\n\n### Deux\n\n::::Columns\nUn\n' })
  const warning = page.getByRole('dialog', { name: 'Exporter la présentation malgré une erreur ?' })
  await (await command(page, 'Exporter en PowerPoint')).evaluate((button: HTMLElement) => [button.click(), button.click()])
  await expect(warning.getByRole('listitem')).toHaveCount(1)
  await expect(warning).toContainText('Ligne 12 : composant ::::Columns à fermer')
  // The keys of the deck stay in the window.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await expect(warning).toHaveCount(0)
  await expect(slide(page)).toContainText('Bilan')
  await expect(page.locator('.reveal.overview')).toHaveCount(0)
  await (await command(page, 'Exporter en PowerPoint')).click()
  await warning.getByRole('button', { name: 'Exporter en PowerPoint' }).click()
  await expect.poll(() => exported).toEqual(['bilan.pptx'])

  await (await command(page, 'Imprimer ou exporter en PDF')).click()
  await warning.getByRole('button', { name: 'Annuler' }).click()
  await expect(warning).toHaveCount(0)
  expect(page.url()).not.toContain('print-pdf')
  await (await command(page, 'Imprimer ou exporter en PDF')).click()
  await warning.getByRole('button', { name: 'Exporter en PDF' }).click()
  await expect.poll(() => printed(page).catch(() => false)).toBe(true)
  expect(exported).toEqual(['bilan.pptx'])
  expect(faults).toEqual([])
})

for (const [format, commandName] of [['pdf', 'Imprimer ou exporter en PDF'], ['pptx', 'Exporter en PowerPoint']] as const) {
  test(`a ${format} export takes the last text of the editor, and the warning judges that one`, async ({ page }) => {
    await notePrints(page.context())
    await openSandbox(page, { deck: '---\ntitle: "Bilan"\nlang: fr\n---\n\n# Bilan\n' })
    const presentation = await present(page)
    const warning = presentation.getByRole('dialog', { name: 'Exporter la présentation malgré une erreur ?' })
    await typeAtEnd(page, '\n---\n\n### Deux\n\n::::Columns\nUn\n')
    await (await command(presentation, commandName)).click()
    await expect(warning).toContainText('composant ::::Columns à fermer')
    await expect(presentation.locator('.slides')).toContainText('Deux')
    await warning.getByRole('button', { name: 'Annuler' }).click()
    await expect(warning).toHaveCount(0)

    // Corrected while the window waits for an answer, then exported without another question.
    await (await command(presentation, commandName)).click()
    await expect(warning).toBeVisible()
    await typeAtEnd(page, '::::\n\n---\n\n### Trois\n')
    const download = format === 'pptx' ? presentation.waitForEvent('download') : undefined
    await warning.getByRole('button', { name: /^Exporter en/ }).click()
    if (download) {
      const slides = Buffer.from(readFileSync(await (await download).path())).toString('latin1').match(/ppt\/slides\/slide\d+\.xml/g)
      expect(new Set(slides).size).toBe(3)
    }
    else {
      await expect.poll(() => printed(presentation).catch(() => false)).toBe(true)
      await expect(presentation.locator('.pdf-page')).toHaveCount(3)
    }
    await expect(presentation.getByRole('dialog')).toHaveCount(0)
    expect(faults).toEqual([])
  })
}

for (const [answer, refuse] of [['refuses', true], ['does not give', false]] as const) {
  test(`the presentation shows without the images that the browser ${answer}, and says so`, async ({ page }) => {
    await page.context().addInitScript((refuse) => {
      IDBFactory.prototype.open = () => {
        if (refuse)
          throw new DOMException('refused', 'UnknownError')
        return new EventTarget() as IDBOpenDBRequest
      }
    }, refuse)
    await page.goto('/robots.txt')
    await page.evaluate(text => localStorage.setItem('vignettes:sandbox:deck', text), `---\ntitle: "Bilan"\nlang: fr\n---\n\n# Un\n\n![](${PNG_SOURCE})\n`)
    await interceptPageViews(page)
    await page.goto(PRESENTER)
    // Until then, the page says that it loads.
    if (!refuse)
      await expect(page.locator('.deck-veil__mark')).toBeVisible()
    await expect(slide(page)).toContainText('Un')
    const missing = page.getByText('Une image de la présentation ne s\'affiche pas')
    await expect(missing).toBeVisible()
    await page.getByRole('button', { name: 'Fermer' }).click()
    await expect(missing).toHaveCount(0)
    await (await command(page, 'Exporter en PowerPoint')).click()
    await expect(page.getByRole('dialog').getByRole('listitem')).toContainText('Une image de la présentation ne s\'affiche pas')
  })
}

test('a deck without a slide says so in the presentation', async ({ page }) => {
  await interceptPageViews(page)
  await page.goto('/robots.txt')
  await page.evaluate(() => localStorage.setItem('vignettes:sandbox:deck', ''))
  await page.goto(PRESENTER)
  await expect(page.getByText('La présentation est vide')).toBeVisible()
  await page.getByRole('link', { name: 'Ouvrir l\'éditeur' }).click()
  await expect(page).toHaveURL(new RegExp(`${FRENCH}$`))
  expect(faults).toEqual([])
})

test('a deck that the page cannot read says so in the presentation', async ({ page }) => {
  await interceptPageViews(page)
  // No text is known to stop the reading: the split of its lines fails here.
  await page.addInitScript(() => {
    const { split } = String.prototype
    Object.assign(String.prototype, {
      split(this: string, ...args: [string, number?]) {
        if (this.includes('# Illisible'))
          throw new Error('unreadable')
        return split.apply(this, args)
      },
    })
  })
  await page.goto('/robots.txt')
  await page.evaluate(() => localStorage.setItem('vignettes:sandbox:deck', '# Illisible\n'))
  await page.goto(PRESENTER)
  await expect(page.getByText('La présentation ne peut pas s\'afficher')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ouvrir l\'éditeur' })).toHaveAttribute('href', FRENCH)
})

test('an icon outside Remix in a deck of an unknown theme stays out of the presentation', async ({ page }) => {
  await openSandbox(page, { path: PRESENTER, deck: fixture('icones-theme-inconnu') })
  await expect(page.locator('.slides p svg')).toHaveCount(1)
})

test('on a phone, « Modifier » opens the slide that the presentation was opened on, then the one it is scrolled to', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const index of [0, 1, 2, 3, 4, 5]) {
    await page.goto('/robots.txt')
    await openSandbox(page, { path: `${PRESENTER}#/${index}` })
    await expect(page.locator('.slides section').nth(index)).toBeInViewport()
    await expect(page.getByRole('link', { name: 'Modifier', includeHidden: true })).toHaveAttribute('href', `${FRENCH}#/${index}/0`)
  }
  // Without a touch, as an assistive technology scrolls.
  await page.locator('.reveal-viewport').evaluate(element => element.scrollTop = 0)
  await expect(page.getByRole('link', { name: 'Modifier', includeHidden: true })).toHaveAttribute('href', `${FRENCH}#/0/0`)
})

test('a phone opens the presentation on the slide of its link, and shows the steps of the next one as it scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openSandbox(page, { path: `${PRESENTER}#/1` })
  const steps = page.locator('.scheme-step')
  await expect(steps).toHaveCount(3)
  await expect(page.getByRole('heading', { name: 'Le parcours' })).toBeInViewport()
  await expect(steps.last()).not.toHaveClass(/\bvisible\b/)
  await page.locator('.reveal').hover()
  await expect(async () => {
    await page.mouse.wheel(0, 500)
    await expect(steps.last()).toHaveClass(/\bvisible\b/, { timeout: 500 })
  }).toPass({ timeout: 15_000 })
  await expect(steps.last()).toBeInViewport()
  expect(faults).toEqual([])
})

test('a file of the deck that the site has not is asked to no one, whatever names it', async ({ page }) => {
  const asked: string[] = []
  page.context().on('request', request => request.url().startsWith('http') && /salamandre/i.test(`${request.url()} ${JSON.stringify(request.headers())}`) && asked.push(request.url()))
  await openSandbox(page, { deck: `---
title: Essai
lang: fr
backgrounds:
  default: fonds/salamandre.png
brand:
  operator: { src: salamandre.png, alt: Logo }
code:
  background: url(salamandre.png)
---

# Essai

![](salamandre.png)

---

<video src="videos/salamandre.mp4" poster="salamandre.png" controls></video>

<video><source src="/salamandre.mp4"></video>

<audio src="salamandre.mp3"></audio>

<img data-src="salamandre.png">

<img srcset="salamandre.png 1x, salamandre-2.png 2x">

<input type="image" src="salamandre.png">

<span style="background-image:url(salamandre.png)">Fond</span>

<span style="background-image:image-set('salamandre.png' 1x)">Fond</span>

<svg width="50" height="50"><image href="salamandre.png" width="20" height="20"/><use href="/salamandre.svg#a"/><rect width="9" height="9" mask="url(salamandre.svg#a)"/></svg>

::Image{src="salamandre.png" style="background:url(salamandre.png)" alt="" preview="salamandre.png"}
::

<span :style='{"backgroundImage":"url(salamandre.png)"}'>Fond</span>

<img :srcset='["salamandre.png 1x"]'>

<div style="background: url(/images/salamandre.png">Fond</div>

<div style="background: image-set('salamandre.png' 1x">Fond</div>

<svg width="50" height="50"><rect width="9" height="9" mask="url(/salamandre.svg#a"/></svg>

[Fond]{style="background: url('/l\\'salamandre.png')"}

![](http:salamandre.png)

<section data-background="/salamandre.png">Fond</section>

---

::Mermaid
\`\`\`mermaid
%%{init: {"themeCSS": "@import 'salamandre.css'; .node { mask: url(salamandre.svg) }"}}%%
flowchart LR
  A["Un dessin"] --> B["<img src='salamandre.png' /> Un plan"]
\`\`\`
::

---

::Mermaid
\`\`\`mermaid
flowchart LR
  A@{ img: "schemas/salamandre.png", label: "Plan", w: 60, h: 60 }
\`\`\`
::
` })
  await page.locator('.cm-line', { hasText: '<audio' }).click()
  await expect(slide(page).locator('video')).toHaveCount(2)
  // No state of the page says that the slide asks for no more files: the test gives it a second.
  await page.waitForTimeout(1000)
  await openSandbox(page, { path: `${PRESENTER}#/1` })
  await expect(slide(page).locator('audio')).toHaveAttribute('src', 'blob:absent/salamandre.mp3')
  await page.keyboard.press('ArrowRight')
  await expect(slide(page).locator('.mermaid-container svg')).toContainText('Un plan')
  await page.keyboard.press('ArrowRight')
  // The same second for the files of the last slide.
  await page.waitForTimeout(1000)
  expect(asked).toEqual([])
})

test('the address of a frame or of a link that the site has not goes to no page view', async ({ page }) => {
  const sent = await openSandbox(page, { path: PRESENTER, deck: '# Un\n\n<iframe src="plans/salamandre.html"></iframe>\n\n[Annexe](annexe-salamandre.pdf)\n\n---\n\n:layout{media="right" src="photos/salamandre.mp4"}\n\n### Deux\n' })
  const missing = (frame: string) => page.frameLocator(`iframe[src="${frame}"]`).locator('#__nuxt').getByText('404')
  await expect(missing('plans/salamandre.html')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(missing('photos/salamandre.mp4')).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await page.getByRole('link', { name: 'Annexe' }).click()
  await expect(page).toHaveURL(/annexe-salamandre\.pdf$/)
  await expect(page.locator('#__nuxt').getByText('404')).toBeVisible()
  await page.waitForLoadState('networkidle')
  const { host } = await umamiOfBuild(page)
  expect(sent.map(({ payload }) => payload.url)).toEqual(host ? [PRESENTER] : [])
})

test('an image of the person shows in a Mermaid diagram', async ({ page }) => {
  await openSandbox(page, { deck: '# Un\n\nPremier\n' })
  await page.locator('.cm-line', { hasText: 'Premier' }).click()
  await chooseImages(page, PNG)
  await drawn(page, 'blob')
  await openSandbox(page, { path: PRESENTER, deck: `# Un\n\n::Mermaid\n\`\`\`mermaid\nflowchart LR\n  A@{ img: "${PNG_SOURCE}", label: "Photo", w: 60, h: 60 }\n\`\`\`\n::\n` })
  await expect(slide(page).locator('.mermaid-container svg image')).toHaveAttribute('href', /^data:image\/png/)
  expect(faults).toEqual([])
})

test('a session sends to Umami its page views and its gestures, and nothing of the deck leaves the browser', async ({ page, baseURL }, testInfo) => {
  await notePrints(page.context())
  const words = /zanzibar|quokka|flamant|marmotte|ornithorynque|gypaete|salamandre/i
  const left: string[] = []
  page.context().on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http'))
      left.push([request.method(), request.url(), JSON.stringify(request.headers()), request.postData() ?? ''].join(' '))
  })
  const sent = await openSandbox(page)
  const { host, websiteId } = await umamiOfBuild(page)

  // The gestures of the editor.
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await page.getByRole('button', { name: 'Aide', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.locator('.cm-line', { hasText: 'huit' }).click()
  await chooseImages(page, { ...PNG, name: 'marmotte.png' })
  await drawn(page, 'blob')
  await page.getByRole('button', { name: 'Insérer', exact: true }).click()
  await page.getByPlaceholder('Rechercher par nom').fill('Quote')
  await page.getByRole('option', { name: /Quote|Citation/ }).first().click()

  // A file: cancelled, refused, then opened. Its words are those searched for.
  const deck = '---\ntitle: Voyage à Zanzibar\ntheme: quokka\nlang: fr\n---\n\n# Zanzibar\n\n---\n\n### Le flamant\n\n![Une marmotte](photos/marmotte.png)\n\n---\n\n### Fin\n'
  await chooseDeck(page, 'ornithorynque.md', deck)
  await opening(page, 'ornithorynque.md').getByRole('button', { name: 'Annuler' }).click()
  await openDeck(page, 'ornithorynque.zip', 'Des notes')
  await expect(notice(page, '« ornithorynque.zip » n\'a pas été ouvert')).toBeVisible()
  await openDeck(page, 'ornithorynque.md', deck)
  await expect(source(page)).toContainText('Zanzibar')
  await typeAtEnd(page, '\n---\n\n### Gypaete\n\n![](gypaete.png)\n')
  // Pictograms that the site has not, as an image and in the two components that draw one.
  await typeAtEnd(page, '\n---\n\n### Pictogrammes\n\n![](/pictograms/salamandre.svg)\n\n:::Diagram\n::Area{at="1,1" picto="salamandre" title="Zone"}\n::\n::Node{id="a" at="1,1" picto="salamandre" title="Carte"}\n::\n:::\n')
  await expect(slide(page).locator('img[src="blob:absent//pictograms/salamandre.svg"]')).toHaveCount(3)
  await page.keyboard.press('ControlOrMeta+Home')
  expect((await downloadDeck(page)).name).toBe('voyage-a-zanzibar.md')
  await menu(page).click()
  await page.evaluate(() => document.addEventListener('click', event => (event.target as Element).closest('a[href^="mailto:"]') && event.preventDefault(), true))
  await page.getByRole('menuitem', { name: 'Nous écrire' }).click()

  // One presentation: its speaker view, an export cancelled, one made, the print view and its way back, then a reload.
  await page.locator('.cm-line', { hasText: 'Le flamant' }).click()
  const presentation = await present(page)
  await expect(presentation).toHaveURL(/#\/le-flamant$/)
  const opened = page.context().waitForEvent('page')
  await presentation.keyboard.press('s')
  const speaker = await opened
  await expect(speaker.frameLocator('#upcoming-slide iframe').locator('section.present')).toBeVisible()
  await speaker.close()
  const file = await downloadBy(presentation, await command(presentation, 'Exporter en PowerPoint'))
  expect(file.name).toBe('voyage-a-zanzibar.pptx')
  await (await command(presentation, 'Imprimer ou exporter en PDF')).click()
  await expect.poll(() => printed(presentation).catch(() => false)).toBe(true)
  await presentation.getByRole('link', { name: /Revenir|Retour/ }).click()
  await expect(presentation.locator('.reveal')).toHaveClass(/\bready\b/)
  await typeAtEnd(page, 'x')
  await (await command(presentation, 'Recharger la présentation')).click()
  await expect(presentation.getByRole('button', { name: 'Recharger la présentation', includeHidden: true })).toHaveCount(0)
  await presentation.waitForLoadState('networkidle')

  testInfo.attach('sent.json', { body: JSON.stringify(sent, null, 2), contentType: 'application/json' })
  const counted = Boolean(host && websiteId)
  expect(sent.map(({ payload }) => [payload.url, payload.name, payload.data])).toEqual(counted
    ? [
        [FRENCH, undefined, undefined],
        [FRENCH, 'panel-opened', { panel: 'outline' }],
        [FRENCH, 'panel-opened', { panel: 'help' }],
        [FRENCH, 'editor-inserted', { kind: 'image', source: 'file', via: 'toolbar' }],
        [FRENCH, 'editor-inserted', { kind: 'component', name: 'Quote', via: 'toolbar' }],
        [FRENCH, 'sandbox-opened', { format: 'md' }],
        [FRENCH, 'sandbox-downloaded', { format: 'md' }],
        [FRENCH, 'contact-opened', {}],
        [PRESENTER, undefined, undefined],
        [PRESENTER, 'sandbox-exported', { format: 'pptx' }],
        [PRESENTER, 'sandbox-exported', { format: 'pdf' }],
      ]
    : [])
  for (const { payload } of sent)
    expect(payload).toMatchObject({ website: websiteId, title: payload.url, referrer: '' })
  expect(left.some(request => request.includes(`${baseURL}${PRESENTER}`))).toBe(true)
  expect(left.filter(request => words.test(request))).toEqual([])
})
