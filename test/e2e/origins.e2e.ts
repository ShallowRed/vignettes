import type { APIRequestContext, Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
import { DECKS, SERVERS, signInAsEditor, STUDIO } from './fixtures/servers.ts'

const DECK = '/slides/composants'

// A request from Node reaches the loopback by its address and names the host in
// a header: the resolver of the system may not know `*.localhost`.
function send(request: APIRequestContext, method: 'GET' | 'POST', host: string, path: string) {
  return request.fetch(`${SERVERS.origins.loopback}${path}`, { method, headers: { host }, maxRedirects: 0 })
}

test('a deck page opened on the studio loads on the deck origin', async ({ page }) => {
  await page.goto(`${STUDIO}${DECK}`)
  await expect(page).toHaveURL(`${DECKS}${DECK}`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
})

test('the sign-in command of a deck opens the login page of the studio', async ({ page }) => {
  await page.goto(`${DECKS}${DECK}`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  const login = await page.locator('.deck-control[href^="/login"]').getAttribute('href')
  await page.goto(`${DECKS}${login}`)
  // The redirect is read decoded: the server of the trials encodes it otherwise.
  await expect(page).toHaveURL(url => url.origin === STUDIO && url.pathname === '/login' && url.searchParams.get('redirect') === `${DECK}#/0/0`)
  await expect(page.locator('.tailwind-app')).toBeVisible()
})

test('a link of the studio to a deck page leaves for the deck origin', async ({ page }) => {
  await page.goto(`${STUDIO}/login`)
  await expect(page.locator('.tailwind-app')).toBeVisible()
  // The server renders the page before the application mounts on it.
  await page.waitForFunction(() => '__vue_app__' in document.querySelector('#__nuxt')!)
  // No page of the studio links to a deck for a visitor without a session: the
  // test pushes the route through the router of the page.
  await page.evaluate((path) => {
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $router: { push: (to: string) => unknown } } } } }).__vue_app__
    return app.config.globalProperties.$router.push(path)
  }, DECK)
  await expect(page).toHaveURL(`${DECKS}${DECK}`)
  await expect(page.locator('.reveal')).toHaveClass(/\bready\b/)
})

test('the deck origin sends a read of the studio to the studio and refuses a write', async ({ request }) => {
  const read = await send(request, 'GET', SERVERS.origins.decksHost, '/')
  expect(read.status()).toBe(302)
  expect(read.headers().location).toBe(`${STUDIO}/`)
  const encoded = await send(request, 'GET', SERVERS.origins.decksHost, '/l%E2%80%99essai%3F')
  expect(encoded.status()).toBe(302)
  expect(encoded.headers().location).toBe(`${STUDIO}/l%E2%80%99essai%3F`)
  expect((await send(request, 'POST', SERVERS.origins.decksHost, '/api/presentations')).status()).toBe(404)
})

test('another address sends a read to the studio and refuses a write', async ({ request }) => {
  const read = await send(request, 'GET', `other.localhost:${SERVERS.origins.port}`, DECK)
  expect(read.status()).toBe(302)
  expect(read.headers().location).toBe(`${STUDIO}${DECK}`)
  expect((await send(request, 'POST', `other.localhost:${SERVERS.origins.port}`, '/api/presentations')).status()).toBe(404)
})

test('the deck origin sets no session cookie of the studio', async ({ page }) => {
  await page.goto(`${DECKS}${DECK}`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await page.evaluate(() => fetch('/api/_auth/session'))
  const names = (await page.context().cookies(DECKS)).map(cookie => cookie.name)
  expect(names).not.toContain('nuxt-session')
})

/** Exports the deck at `path` with the PowerPoint command, and gives the name and the parts of the file. */
async function exportPowerPoint(page: Page, path: string) {
  await page.goto(`${DECKS}${path}`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.locator('.deck-veil')).toBeHidden()

  await page.locator('.deck-controls').hover()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exporter en PowerPoint' }).click()
  const file = await download
  return { name: file.suggestedFilename(), zip: await JSZip.loadAsync(await readFile((await file.path())!)) }
}

test('the PowerPoint command, on trial, downloads a file with a slide per slide of the deck', async ({ page }) => {
  const { name, zip } = await exportPowerPoint(page, DECK)
  const slides = await page.locator('.reveal .slides section:not(.stack)').count()

  expect(name).toBe('composants.pptx')
  expect(Object.keys(zip.files).filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path))).toHaveLength(slides)
  expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('<a:t>Composants</a:t>')
})

test('the tooltip of the PowerPoint command stays in the window when the export fails under the pointer', async ({ page }) => {
  // One icon alone follows the command for a person who may edit the deck.
  await signInAsEditor(page)
  await page.goto(`${STUDIO}${DECK}`)
  await expect(page.locator('.deck-veil')).toBeHidden()
  // The library of the export loads on the first click.
  await page.route('**/_nuxt/**', route => route.abort())
  await page.locator('.deck-controls').hover()
  const command = page.getByRole('button', { name: 'Exporter en PowerPoint' })
  const tip = command.locator('.deck-control__tip')
  await command.hover()
  await expect(tip).toHaveCSS('opacity', '1')
  await command.click()
  await expect(tip).toHaveText('L’export PowerPoint a échoué. Réessayez.')
  await expect(tip).toBeInViewport({ ratio: 1 })
})

test('each slide keeps in the PowerPoint file the place of its photo, the size of its text and the weight of its title', async ({ page }) => {
  const { zip } = await exportPowerPoint(page, '/slides/photos')
  const numbers = (xml: string, pattern: RegExp) => xml.match(pattern)?.slice(1).map(Number) ?? []
  const [width, height] = numbers(await zip.file('ppt/presentation.xml')!.async('string'), /<p:sldSz cx="(\d+)" cy="(\d+)"/) as [number, number]
  const slides = page.locator('.reveal .slides section')
  for (let index = 0; index < await slides.count(); index++) {
    const shown = await slides.nth(index).evaluate((section) => {
      const slide = section.getBoundingClientRect()
      const hidden = getComputedStyle(section).display === 'none'
      const media = section.querySelector('.slide-media-pane.fit-cover:not(.is-scaled)')?.getBoundingClientRect()
      const within = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * 1000)
      const size = (selector: string) => Number.parseFloat(getComputedStyle(section.querySelector(selector)!).fontSize)
      return {
        hidden,
        photo: media && [(media.left - slide.left) / slide.width, (media.right - slide.left) / slide.width, (media.top - slide.top) / slide.height, (media.bottom - slide.top) / slide.height].map(within),
        sizes: [size('h1, h2, h3'), size('article p')],
        bold: Number(getComputedStyle(section.querySelector('h1, h2, h3')!).fontWeight) >= 600,
        width: Number.parseFloat(getComputedStyle(section.closest('.slides')!).width),
      }
    })
    expect(shown.hidden, `slide ${index + 1} is laid out`).toBe(false)
    const xml = await zip.file(`ppt/slides/slide${index + 1}.xml`)!.async('string')
    if (shown.photo) {
      const [x, y, w, h] = numbers(xml, /<p:pic>.*?<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/s) as [number, number, number, number]
      const written = [x / width, (x + w) / width, y / height, (y + h) / height].map(share => share * 1000)
      // In thousandths of the slide, as the export rounds its measures.
      written.forEach((edge, at) => expect(Math.abs(edge - shown.photo![at]!), `edge ${at} of the photo of slide ${index + 1}`).toBeLessThan(2))
    }
    // The first run is the title, and the text of the deck starts with "Le bilan" or "Un paragraphe"; the slide is 13.333 inches wide.
    const runs = xml.split('<a:r>').slice(1)
    const texts = [runs[0]!, runs.find(run => /<a:t>(?:Le bilan|Un paragraphe)/.test(run))!]
    expect(/<a:rPr[^>]* b="1"/.test(runs[0]!), `the title of slide ${index + 1} is bold`).toBe(shown.bold)
    texts.forEach((run, at) => expect(numbers(run, / sz="(\d+)"/)[0]! / 100, `text ${at} of slide ${index + 1}`).toBeCloseTo(shown.sizes[at]! * 13.333 * 72 / shown.width, 0))
  }
})

test('the PowerPoint file writes the links of a dark slide in the color the page shows', async ({ page }) => {
  const { zip } = await exportPowerPoint(page, '/slides/liens-sur-fond-sombre')
  const colors = await Promise.all([1, 2, 3, 4, 5].map(async (number) => {
    const runs = (await zip.file(`ppt/slides/slide${number}.xml`)!.async('string')).split('<a:r>').filter(run => run.includes('<a:hlinkClick'))
    return runs.map(run => run.match(/<a:srgbClr val="(\w+)"/)![1])
  }))
  expect(colors).toEqual([['000091', '000091'], ['FFFFFF', 'FFFFFF'], ['FFFFFF', 'FFFFFF'], ['000091', '000091'], ['FFFFFF']])
  // The link on the image, the card and the slide number stand on the light surface of the theme, though a slide under a veil comes first.
  const card = await zip.file('ppt/slides/slide4.xml')!.async('string')
  expect(card.match(/<\/a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/g)).toHaveLength(3)
  expect(card.split('<a:r>').find(run => run.includes('<a:t>Une carte'))).toMatch(/<a:srgbClr val="666666"/)
})

test('the PowerPoint file keeps the place and the size of the bloc marque and of the subtitle, and the size of the pinned link', async ({ page }) => {
  /** The top of the elements, in thousandths of the height of the first slide, and the size of their text in points of the file. */
  const shown = (selector: string) => page.locator('.reveal .slides section').first().evaluate((section, selector) => {
    const slide = section.getBoundingClientRect()
    const width = Number.parseFloat(getComputedStyle(section.closest('.slides')!).width)
    return [...section.querySelectorAll(selector)].map(element => ({
      top: (element.getBoundingClientRect().top - slide.top) / slide.height * 1000,
      size: Number.parseFloat(getComputedStyle(element).fontSize) * 13.333 * 72 / width,
    }))
  }, selector)
  /** The top of a shape of the first slide that holds `mark`, in the same unit, and the size of its text. */
  const written = async (zip: JSZip, mark: string) => {
    const height = Number((await zip.file('ppt/presentation.xml')!.async('string')).match(/<p:sldSz cx="\d+" cy="(\d+)"/)![1])
    const shape = (await zip.file('ppt/slides/slide1.xml')!.async('string')).split(/<p:(?:sp|pic)>/).find(part => part.includes(mark))!
    return { top: Number(shape.match(/<a:off x="-?\d+" y="(-?\d+)"/)![1]) / height * 1000, size: Number(shape.match(/ sz="(\d+)"/)?.[1]) / 100 }
  }

  const branded = await exportPowerPoint(page, '/slides/marque-et-photos')
  const [mark] = await shown('.slide-brand__mark')
  const emblem = await written(branded.zip, 'descr="Marianne"')
  expect(Math.abs(emblem.top - mark!.top)).toBeLessThan(2)
  const title = await written(branded.zip, '<a:t>MINISTÈRE')
  expect(title.size).toBeCloseTo(mark!.size, 0)
  expect(title.top).toBeGreaterThan(emblem.top)
  expect((await written(branded.zip, 'descr="Liberté, Égalité, Fraternité"')).top).toBeGreaterThan(title.top)
  await written(branded.zip, 'descr="Agence"')

  const subtitled = await exportPowerPoint(page, '/slides/composants')
  const [subtitle] = await shown('.slide-subtitle p')
  const line = await written(subtitled.zip, '<a:t>Une diapositive par composant')
  expect(Math.abs(line.top - subtitle!.top)).toBeLessThan(2)
  expect(line.size).toBeCloseTo(subtitle!.size, 0)

  const { zip } = await exportPowerPoint(page, '/slides/photos')
  const xml = await zip.file('ppt/slides/slide3.xml')!.async('string')
  const link = page.locator('.reveal .slides section').nth(2).locator('.slide-quicklink')
  const size = await link.evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize) * 13.333 * 72 / Number.parseFloat(getComputedStyle(element.closest('.slides')!).width))
  expect(Number(xml.split('<a:r>').find(run => run.includes('<a:t>Lire la synthèse'))!.match(/ sz="(\d+)"/)![1]) / 100).toBeCloseTo(size, 0)
})
