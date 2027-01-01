import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

// The rules of docs/design/0002, on the slides of `composition.md`, which the theme dsfr draws.

const SLIDES = ['', 'texte-et-liste', 'tableau', 'graphique', 'diagramme', 'image', 'libelles-longs', 'libelles-sur-deux-rangees', 'libelles-a-la-largeur-de-lespace', 'cartes-de-hauteurs-inegales', 'six-cartes', 'rangement-automatique', 'rangement-a-angles-droits', 'colonnes', 'citation', 'code', 'etapes-a-pictogramme', 'etapes-a-icone', 'etapes-sans-signe', 'sequence', 'visite-dun-fichier', 'capture-a-cote-du-texte', 'titre-compact']

async function openSlide(page: Page, slide: string) {
  await page.goto(`/slides/composition#/${slide}`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  await expect(page.locator('.reveal .slides section.present [data-rendering]')).toHaveCount(0)
}

/** The texts of the slide shown, in slide pixels, and the left edge of its column. */
function textsOf(page: Page) {
  return page.locator('.reveal .slides section.present').evaluate((slide: HTMLElement) => {
    const box = slide.getBoundingClientRect()
    const scale = box.width / slide.offsetWidth
    const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT)
    const texts = []
    while (walker.nextNode()) {
      const range = document.createRange()
      range.selectNodeContents(walker.currentNode)
      const { left, width, height } = range.getBoundingClientRect()
      const element = walker.currentNode.parentElement!
      const { fontSize, lineHeight, visibility } = getComputedStyle(element)
      // The number of a step is a mark, in a circle of a line.
      if (walker.currentNode.textContent!.trim() && width > 1 && height > 1 && visibility !== 'hidden' && !element.closest('.picto-card__n'))
        texts.push({ written: walker.currentNode.textContent!.trim(), code: Boolean(element.closest('pre')), size: Number.parseFloat(fontSize), line: element.closest('svg') ? 0 : Number.parseFloat(lineHeight), left: (left - box.left) / scale })
    }
    return { texts, margin: Number.parseFloat(getComputedStyle(slide).paddingLeft) }
  })
}

test.describe('the composition of a slide', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'The measures come from the theme stylesheet; Chromium is enough to keep its rules.')

  test('sets its texts in the sizes of the scale, on lines of a third of the body line', async ({ page }) => {
    for (const slide of SLIDES) {
      await openSlide(page, slide)
      const { texts } = await textsOf(page)
      expect(texts.length, slide).toBeGreaterThan(0)
      expect(texts.filter(({ size, code }) => !(code ? [16] : [18, 24, 32, 40, 64]).includes(Math.round(size))), slide).toEqual([])
      expect(texts.filter(({ line }) => Math.abs(line / 12 - Math.round(line / 12)) > 0.01), slide).toEqual([])
    }
  })

  test('starts its title, its texts and its figures on the left margin', async ({ page }) => {
    for (const [slide, ...written] of [
      ['texte-et-liste', 'Texte et liste', 'En ligne', 'La demande prend neuf minutes.'],
      ['tableau', 'Tableau', 'Étape', 'Dépôt'],
      ['graphique', 'Graphique', 'Demandes reçues', 'Nord', 'Source : direction du numérique'],
      ['image', 'Image', 'Écran de confirmation'],
      ['colonnes', 'Colonnes', 'Au guichet'],
      ['citation', 'Citation', 'Je passe plus de temps à expliquer la décision.', 'Nadia Benali'],
      ['etapes-a-pictogramme', 'Étapes à pictogramme', 'Douze questions'],
      ['etapes-a-icone', 'Étapes à icône', 'Douze questions'],
      ['etapes-sans-signe', 'Étapes sans signe', 'Douze questions'],
      ['sequence', 'Séquence', '10 h 00', 'État'],
      ['titre-compact', 'Titre compact', 'Le titre laisse sa place au contenu.'],
    ] as const) {
      await openSlide(page, slide)
      await expect.poll(async () => {
        const { texts, margin } = await textsOf(page)
        return written.filter(text => !(Math.abs((texts.find(found => found.written.replace(/\s/g, ' ') === text)?.left ?? Infinity) - margin) < 3))
      }, slide).toEqual([])
    }
  })

  test('sets the arrow of a step at the middle of its sign, or of its title without one, and its number beside its title', async ({ page }) => {
    for (const [slide, sign] of [['etapes-a-pictogramme', '.picto-card__picto'], ['etapes-a-icone', '.picto-card__icon'], ['etapes-sans-signe', '.picto-card__title']] as const) {
      await openSlide(page, slide)
      const middles = await page.locator('.reveal .slides section.present .scheme-step').last().evaluate((step, sign) => {
        const middle = (selector: string) => {
          const { top, bottom } = step.querySelector(selector)!.getBoundingClientRect()
          return (top + bottom) / 2
        }
        return { arrow: middle('.scheme-step__arrow') - middle(sign), number: middle('.picto-card__n') - middle('.picto-card__title') }
      }, sign)
      expect(Math.abs(middles.arrow), slide).toBeLessThan(1)
      expect(Math.abs(middles.number), slide).toBeLessThan(1)
    }
  })

  test('gives the cards on a photo the accent of the page, and the arrow between them a lighter one', async ({ page }) => {
    await openSlide(page, 'cartes-sur-une-photo')
    const present = page.locator('.reveal .slides section.present')
    const accent = 'rgb(0, 0, 145)'
    await expect(present.locator('.picto-card__n')).toHaveCSS('background-color', accent)
    await expect(present.locator('.diagram-node--emphasis .picto-card')).toHaveCSS('border-top-color', accent)
    await expect(present.locator('.picto-card--planned')).toHaveCSS('border-top-color', accent)
    await expect(present.locator('.schema-legend__swatch--planned')).toHaveCSS('border-top-color', accent)
    await expect(present.locator('p code')).toHaveCSS('color', accent)
    for (const line of ['.diagram__edges:not(.diagram__edges--labels)', '.schema-legend__line'])
      await expect(present.locator(line)).toHaveCSS('color', 'rgb(133, 133, 246)')
  })

  test('writes the heading without a card of a diagram on a photo in the text color of the slide', async ({ page }) => {
    await openSlide(page, 'cartes-sur-une-photo')
    const present = page.locator('.reveal .slides section.present')
    const shadow = await present.locator('p', { hasText: 'Une réponse porte' }).evaluate(text => getComputedStyle(text).textShadow)
    expect(shadow).not.toBe('none')
    const heading = present.locator('.diagram-node--plain .picto-card__title')
    await expect(heading).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(heading).toHaveCSS('text-shadow', shadow)
  })

  test('writes the texts of a sequence on a photo in the accent or a dark tint, without the shadow of the photo', async ({ page }) => {
    await openSlide(page, 'sequence-sur-une-photo')
    const texts = page.locator('.reveal .slides section.present :is(.sequence-remark p, .sequence-state)')
    await expect(texts).toHaveCount(4)
    for (const text of await texts.all())
      await expect(text).toHaveCSS('text-shadow', 'none')
    for (const text of (await texts.all()).slice(0, 3))
      await expect(text).toHaveCSS('color', 'rgb(0, 0, 145)')
    const tint = await texts.last().evaluate(text => getComputedStyle(text).color)
    expect(Number(tint.match(/^oklab\(([\d.]+)/)?.[1])).toBeLessThan(0.5)
  })

  test('writes a block of code without highlighting in the color of its code theme, under the theme minimal', async ({ page }) => {
    await page.goto('/slides/mise-en-page-minimal#/code-sans-coloration')
    const block = page.locator('.reveal .slides section.present pre')
    await expect(block).toHaveCSS('background-color', 'rgb(36, 41, 46)')
    await expect(block.locator('code')).toHaveCSS('color', 'rgb(225, 228, 232)')
  })

  // The width of the window sets the scale of the slide, and moves the measure of a text by a fraction of a pixel.
  for (const [width, height] of [[1200, 800], [1280, 720], [1440, 900], [1920, 1080]] as const) {
    test(`keeps the labels of a diagram clear of its cards, its other arrows, one another and its title at ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      for (const [slide, labels] of [['diagramme', 3], ['libelles-longs', 3], ['libelles-sur-deux-rangees', 6], ['libelles-a-la-largeur-de-lespace', 3], ['cartes-de-hauteurs-inegales', 1], ['six-cartes', 5], ['rangement-automatique', 3], ['aller-et-retour', 2], ['rangement-a-angles-droits', 3]] as const) {
        await openSlide(page, slide)
        const present = page.locator('.reveal .slides section.present')
        await expect(present.locator('.diagram text'), slide).toHaveCount(labels)
        await expect.poll(() => present.evaluate((slide) => {
          const { top } = slide.querySelector('.diagram')!.getBoundingClientRect()
          const cards = [...slide.querySelectorAll('.picto-card')].map(card => card.getBoundingClientRect())
          const [arrows, labels] = [...slide.querySelectorAll('.diagram__edges')].map(layer => [...layer.querySelectorAll('.diagram__edge')])
          const boxes = labels!.map(label => label.querySelector('text')?.getBoundingClientRect())
          const points = arrows!.map((arrow) => {
            const line = arrow.querySelector('path')!
            return Array.from({ length: 101 }, (_, i) => line.getPointAtLength(line.getTotalLength() * i / 100).matrixTransform(line.getScreenCTM()!))
          })
          return boxes.flatMap((box, own) => {
            if (!box)
              return []
            const covers = (other?: DOMRect) => other && box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top
            const covered = [
              // The font stands a little past its line.
              box.top < top - 6 && 'title',
              cards.some(covers) && 'card',
              boxes.some((other, index) => index !== own && covers(other)) && 'label',
              points.some((line, index) => index !== own && line.some(({ x, y }) => covers(new DOMRect(x, y, 0, 0)))) && 'arrow',
            ].filter(Boolean)
            return covered.length ? [`${labels![own]!.textContent!.trim()}: ${covered.join(', ')}`] : []
          })
        }), slide).toEqual([])
      }
    })
  }
})
