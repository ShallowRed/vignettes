import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { OVERFLOW_THRESHOLD, sectionOverflow } from '../../packages/editor/src/utils/preview-overflow.ts'

// The charts of a deck in the font of its theme, whose widths a browser alone knows.

/** Opens a slide of the deck of charts, and gives its chart once drawn. */
async function openChart(page: Page, slide: string): Promise<Locator> {
  await page.goto(`/slides/graphiques#/${slide}`)
  await expect(page.locator('.reveal.ready')).toHaveCount(1)
  const chart = page.locator('.reveal .slides section.present .chart')
  await expect(chart.locator('.chart-drawing svg').first()).toBeVisible()
  return chart
}

/** The names and the numbers of a chart that go out of it, and the texts that cover one another, by a pixel at least. The box of a leaning text covers more than its letters: the deck has none. */
function misplacedTexts(chart: Locator) {
  return chart.evaluate((figure: HTMLElement) => {
    const frame = figure.getBoundingClientRect()
    const scale = frame.width / figure.offsetWidth
    const texts = [...figure.querySelectorAll<SVGTextElement>('.chart-drawing text')].filter(text => text.textContent).map((text) => {
      const { left, right, top, bottom } = text.getBoundingClientRect()
      // The box of a text adds to its lines a blank that each font and each browser sets.
      const spans = [...text.querySelectorAll('tspan')]
      const { width, height } = text.getBBox()
      const blank = (height - (spans.length || 1) * Number.parseFloat(getComputedStyle(text).fontSize)) / 2 * scale
      const side = (width - Math.max(...(spans.length ? spans : [text]).map(line => line.getComputedTextLength()))) / 2 * scale
      return {
        written: text.textContent,
        // Plot writes the title of an axis along the edge of the drawing.
        title: Boolean(text.closest('[aria-label$="-axis label"]')),
        left: left + side,
        right: right - side,
        top: top + blank,
        bottom: bottom - blank,
      }
    })
    return {
      cut: texts.filter(({ title, left, right, top, bottom }) => !title && (left < frame.left - 1 || right > frame.right + 1 || top < frame.top - 1 || bottom > frame.bottom + 1)).map(({ written }) => written),
      covered: texts.flatMap((text, index) => texts.slice(index + 1)
        .filter(other => Math.min(text.right, other.right) - Math.max(text.left, other.left) > 1 && Math.min(text.bottom, other.bottom) - Math.max(text.top, other.top) > 1)
        .map(other => `${text.written} / ${other.written}`)),
    }
  })
}

for (const slide of ['barres', 'colonnes', 'groupes', 'panneaux', 'panneaux-de-colonnes', 'années', 'lignes-groupees']) {
  test(`a chart writes its names and its numbers whole and apart, and ends in its slide: ${slide}`, async ({ page }) => {
    const chart = await openChart(page, slide)
    expect(await misplacedTexts(chart)).toEqual({ cut: [], covered: [] })
    // The data table, for the screen readers, comes after the drawing.
    const overflow = await page.evaluate<number>(`(${sectionOverflow.toString()})(
      document.querySelector('.reveal .slides'),
      document.querySelector('.reveal .slides section.present:not(.stack)'),
      document.querySelector('.reveal .slides').offsetHeight,
    )`)
    expect(overflow).toBeLessThanOrEqual(OVERFLOW_THRESHOLD)
  })
}

for (const slide of ['panneaux', 'panneaux-de-colonnes']) {
  test(`the panels of a chart share the line of their bars and the size of their numbers: ${slide}`, async ({ page }) => {
    const chart = await openChart(page, slide)
    const [first, second] = await chart.locator('.chart-drawing').evaluateAll(drawings => drawings.map(drawing => ({
      bars: [...drawing.querySelectorAll('[aria-label="bar"] rect')].map(bar => Math.round(bar.getBoundingClientRect().bottom)),
      numbers: getComputedStyle(drawing.querySelector('[aria-label="text"]')!).fontSize,
    })))
    expect(second).toEqual(first)
  })
}

test('the texts of a chart have the size of the small text of the slide, whether their names lack room or not', async ({ page }) => {
  for (const slide of ['colonnes', 'groupes']) {
    const chart = await openChart(page, slide)
    const sizes = await chart.evaluate(figure => [...figure.querySelectorAll('.chart-drawing text, .chart-subtitle, .chart-caption')].map(text => getComputedStyle(text).fontSize))
    expect([...new Set(sizes)], slide).toEqual(['18px'])
  }
})

for (const slide of ['barres', 'commentaires', 'lignes-groupees']) {
  test(`the names of the rows start on the left edge of the chart, at the middle of their bars: ${slide}`, async ({ page }) => {
    const chart = await openChart(page, slide)
    const rows = await chart.evaluate((figure) => {
      const names = [...figure.querySelectorAll('[aria-label="y-axis tick label"] text')].map(name => name.getBoundingClientRect())
      const bars = [...figure.querySelectorAll('[aria-label="bar"] rect')].map(bar => bar.getBoundingClientRect())
      const middle = ({ top, bottom }: DOMRect) => (top + bottom) / 2
      return {
        edges: names.map(({ left }) => Math.abs(left - figure.getBoundingClientRect().left)),
        offsets: names.map(name => Math.min(...bars.map(bar => Math.abs(middle(bar) - middle(name))))),
      }
    })
    expect(rows.edges.length).toBeGreaterThan(1)
    expect(Math.max(...rows.edges, ...rows.offsets)).toBeLessThan(3)
  })
}

test('the height of a chart holds its drawing and the blank that parts it from its titles and its caption', async ({ page }) => {
  const chart = await openChart(page, 'hauteur')
  const height = await chart.evaluate((figure: HTMLElement) => {
    const edge = (selector: string) => figure.querySelector(selector)!.getBoundingClientRect()
    return (edge('.chart-caption').top - edge('.chart-panel .chart-title').bottom) / (figure.getBoundingClientRect().width / figure.offsetWidth)
  })
  expect(height).toBeCloseTo(200, 0)
})

test('the texts of a chart leave its marks half of its height and a sixteenth of its width', async ({ page }) => {
  const chart = await openChart(page, 'commentaires')
  const marks = await chart.evaluate((figure: HTMLElement) => ({
    height: figure.querySelector<SVGGElement>('[aria-label="rule"]')!.getBBox().height,
    part: figure.querySelector<SVGGElement>('[aria-label="bar"]')!.getBBox().width / figure.offsetWidth,
  }))
  expect(marks.height).toBeCloseTo(60)
  expect(marks.part).toBeCloseTo(1 / 16)
})

test('a chart writes its years as names, in the order of the rows', async ({ page }) => {
  const chart = await openChart(page, 'années')
  await expect(chart.locator('[aria-label="x-axis tick label"] text')).toHaveText(['2024', '2023', '2022'])
  await expect(chart.locator('[aria-label="text"] text')).toHaveText(['2 480', '2 340', '2 100'])
})
