import type { BrowserContext, Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, expect, test } from '@playwright/test'
import { pictogramNames } from '@vignettes/core/deck-assets'
import { SPEAKER_VIEW_SCRIPT_HASHES } from '@vignettes/core/render'
import { DECK_HIGHLIGHT } from '@vignettes/nuxt/build/highlight'
import { slideDisplays, slideStyles } from '../fixtures/slide-styles.ts'
import { interceptPageViews, umamiOfBuild } from './umami.ts'

// The sandbox on the generated site: a deck written without an account, kept
// by the browser, under the policy its pages carry.

const FRENCH = '/fr/bac-a-sable'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const EXAMPLE = read('../../../site/app/sandbox/exemple.fr.md')
const PICTOGRAMS = pictogramNames(readdirSync(fileURLToPath(new URL('../../../public/pictograms', import.meta.url)), { recursive: true }) as string[]).length
const fixture = (name: string) => read(`../fixtures/decks/${name}.md`)

// A key of the messages of the editor that a locale lacks, which the plugin
// `missing-messages.client.ts` of the editor writes once the page carries its flag.
const EDITOR_MESSAGE_MISSING = /^\[i18n\] missing \S+ (?:editor|reference|auth\.viewer\.controls)\./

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
  await interceptPageViews(page)
  if (deck !== undefined) {
    await page.goto('/robots.txt')
    await page.evaluate(text => localStorage.setItem('vignettes:sandbox:deck', text), deck)
  }
  await page.goto(path)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
}

/** Types at the end of the deck. */
async function typeAtEnd(page: Page, text: string) {
  await source(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(text)
}

test('the sandbox opens the example deck in the language of the page, without the header of the site', async ({ page }) => {
  for (const { path, title, deck, docs, contact, subject } of [
    { path: FRENCH, title: 'Bac à sable', deck: 'La randonnée de l\'équipe', docs: '/fr/docs', contact: 'Nous écrire', subject: 'Vignettes : message depuis le bac à sable' },
    { path: '/en/playground', title: 'Playground', deck: 'The team hike', docs: '/en/docs', contact: 'Write to us', subject: 'Vignettes: message from the playground' },
  ]) {
    await openSandbox(page, { path })
    await expect(page).toHaveTitle(new RegExp(`^${title}`))
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    await expect(source(page)).toContainText(deck)
    await expect(page.getByRole('banner')).toHaveCount(0)
    await expect(page.getByRole('contentinfo')).toHaveCount(0)
    await menu(page).click()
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
  for (const path of [FRENCH, '/en/playground']) {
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
  await expect(page.getByRole('option', { name: 'Téléverser une image' })).toHaveCount(0)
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
  await typeAtEnd(page, 'Une ligne de plus')
  await expect(source(page)).toContainText('Une ligne de plus')
  await context.close()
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

test('a text the browser refused stays on screen when another tab writes, and Mod-z brings it back after this tab takes over', async ({ context }) => {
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
  const refused = first.getByText('Copiez-le avant d\'écrire ici')
  await expect(refused).toBeVisible()
  await typeAtEnd(second, 'Du second onglet.')
  await expect(first.locator('.cm-line').last()).toHaveText('X')
  // The history joins the changes made within half a second.
  await first.waitForTimeout(600)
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

  await source(page).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(source(page)).not.toContainText('Mon texte')
  expect(await storedDeck(page)).toBe(EXAMPLE)
})

test('an icon outside Remix in a deck of an unknown theme draws nothing and is reported', async ({ page }) => {
  await openSandbox(page, { deck: fixture('icones-theme-inconnu') })
  await page.locator('.cm-line', { hasText: 'Remix :i' }).click()
  await expect(slide(page)).toContainText('Material')
  await expect(slide(page).locator('p svg')).toHaveCount(1)
  await expect(page.getByRole('list', { name: 'Problèmes dans le texte' })).toContainText('icône « mdi:home » hors du thème')
  // The stylesheet of the theme, which the site does not hold.
  expect(faults).toEqual([expect.stringContaining('404')])
})

test('a code block of each language takes the classes of its roles', async ({ page }) => {
  await openSandbox(page, { deck: fixture('coloration') })
  for (const lang of DECK_HIGHLIGHT.langs)
    await expect(page.locator(`.reveal .slides pre.language-${lang} [class^="code-"]`).first(), lang).toBeAttached()
  expect(faults).toEqual([])
})

for (const deck of ['composants', 'mise-en-page']) {
  test(`the slides of ${deck} off the screen keep the display they have in the studio`, async ({ page }) => {
    await openSandbox(page, { deck: fixture(deck) })
    expect(await slideDisplays(page.locator('.reveal'))).toMatchSnapshot(`deck-displays-${deck}.json`)
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`in ${colorScheme} mode`, () => {
    test.use({ colorScheme })

    test('a slide of the preview takes the computed styles of the deck page', async ({ page }) => {
      await openSandbox(page, { deck: fixture('styles-du-deck') })
      await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${colorScheme}\\b`))
      await page.locator('.cm-line', { hasText: 'Un paragraphe avec' }).click()
      await expect(slide(page).locator('table')).toBeVisible()
      expect(await slideStyles(page.locator('.reveal'))).toMatchSnapshot('deck-styles.txt')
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
