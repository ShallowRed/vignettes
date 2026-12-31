import type { ChartData } from '../../packages/charts/src/runtime/data.ts'
import { readFileSync } from 'node:fs'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { registerDeckExtension, resetDeckExtensions } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { CHARTS_EXTENSION } from '../../packages/charts/src/extension.ts'
import { chartCodeBlock } from '../../packages/charts/src/runtime/content.ts'
import { readChartData } from '../../packages/charts/src/runtime/data.ts'
import { CHART_MESSAGES, chartErrorMessage } from '../../packages/charts/src/runtime/messages.ts'
import { CATEGORY_COLORS, chartPlan, chartSpecSchema, readChartSpec } from '../../packages/charts/src/runtime/spec.ts'
import { safeNodes } from '../../packages/nuxt/src/runtime/utils/slide-rendering.ts'

function data(csv: string): ChartData {
  const read = readChartData(csv)
  if ('error' in read)
    throw new Error(read.error.code)
  return read.data
}
const MEASURES = data('approche,scripts,lcp,score,red\nHTMX,54,"4,1",85,a\nAstro,305,"10,1",58,b')

function plan(props: Record<string, unknown>, rows = MEASURES) {
  const read = readChartSpec(props)
  if ('error' in read)
    return read
  return chartPlan(read.spec, rows)
}

// Every value a plan holds is data: no function, no class instance.
function plainValues(value: unknown): boolean {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value))
    return true
  if (Array.isArray(value))
    return value.every(plainValues)
  return typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && Object.values(value!).every(plainValues)
}

describe('readChartSpec', () => {
  it.each([
    ['a key outside the list', { alt: 'A', marks: [{ mark: 'barX' }], onclick: 'x' }, { code: 'unknown-key', path: '', key: 'onclick' }],
    ['a mark outside the list', { alt: 'A', marks: [{ mark: 'image' }] }, { code: 'invalid', path: 'marks.0.mark' }],
    ['a link written in a mark', { alt: 'A', marks: [{ mark: 'barX', x: 'scripts', href: 'scripts' }] }, { code: 'unknown-key', path: 'marks.0', key: 'href' }],
    ['a color written as url(…)', { alt: 'A', marks: [{ mark: 'barX' }], color: { range: ['url(#a)'] } }, { code: 'invalid', path: 'color.range.0' }],
    ['a chart without alt', { marks: [{ mark: 'barX' }] }, { code: 'missing', path: 'alt' }],
    ['a chart without marks', { alt: 'A' }, { code: 'missing', path: 'marks' }],
    ['a chart with no mark', { alt: 'A', marks: [] }, { code: 'invalid', path: 'marks' }],
  ])('refuses %s', (_, props, error) => {
    expect(readChartSpec(props)).toEqual({ error })
  })
})

describe('chartPlan', () => {
  // The line at zero that the bars stand on.
  const base = { mark: 'ruleX', options: { x: 0, stroke: 'currentColor' } }

  it('draws the marks on the fields, and gives a mark without a color the accent of the theme', () => {
    expect(plan({ alt: 'A', marks: [{ mark: 'barX', x: 'scripts', y: 'approche' }] })).toEqual({ panels: [{
      options: { y: { label: null, paddingInner: 1 / 3, paddingOuter: 0 } },
      marks: [{ mark: 'barX', options: { x: 'scripts', y: 'approche', fill: 'var(--accent)' } }, base],
    }] })
  })

  it('stands the bars on one line at zero, that of the description when it draws one', () => {
    const rules = (props: Record<string, unknown>) => {
      const result = plan({ alt: 'A', ...props })
      return 'panels' in result ? result.panels[0]!.marks.filter(({ mark }) => mark.startsWith('rule')).map(({ options }) => options) : result
    }
    const bars = { mark: 'barY', x: 'approche', y: 'scripts' }
    expect(rules({ marks: [bars] })).toEqual([{ y: 0, stroke: 'currentColor' }])
    expect(rules({ marks: [bars, { mark: 'ruleY', y: 0, strokeWidth: 2 }] })).toEqual([{ y: 0, stroke: 'currentColor', strokeWidth: 2 }])
    expect(rules({ marks: [bars], y: { type: 'log' } })).toEqual([])
    expect(rules({ marks: [{ mark: 'barX', x1: 'scripts', x2: 'score', y: 'approche' }] })).toEqual([])
  })

  it('draws the lines in the accent, and a rule at a given value in the color of the text', () => {
    expect(plan({ alt: 'A', marks: [{ mark: 'lineY', x: 'approche', y: 'scripts' }, { mark: 'ruleY', y: 0 }] })).toMatchObject({ panels: [{
      marks: [{ options: { stroke: 'var(--accent)', strokeWidth: 3 } }, { options: { stroke: 'currentColor' } }],
    }] })
  })

  it('sets the bars of a group side by side, and a blank between two groups', () => {
    expect(plan({ alt: 'A', marks: [{ mark: 'barY', fx: 'approche', x: 'approche', y: 'scripts' }] })).toMatchObject({ panels: [{
      options: { x: { padding: 0 }, fx: { paddingInner: 1 / 3, paddingOuter: 0, label: null } },
    }] })
  })

  it('draws one panel per field, on its own scale, the axis of the categories on the first one only', () => {
    const result = plan({
      alt: 'A',
      marginLeft: 120,
      marks: [{ mark: 'barX', x: '$panel', y: 'approche' }, { mark: 'text', x: '$panel', y: 'approche', text: '$panel', dx: 6 }],
      panels: [{ field: 'scripts', title: 'Scripts', subtitle: 'en ko' }, { field: 'lcp', title: 'LCP' }],
    })
    expect(result).toMatchObject({ panels: [
      { title: 'Scripts', subtitle: 'en ko', options: { marginLeft: 120 }, marks: [{ options: { x: 'scripts' } }, { options: { text: 'scripts' }, numericText: { field: 'scripts', names: false } }, base] },
      { title: 'LCP', options: { marginLeft: 0, y: { axis: null } }, marks: [{ options: { x: 'lcp' } }, { numericText: { field: 'lcp', names: false } }, base] },
    ] })
  })

  it('reads the years of the bars as names, in their texts and on the axis that the first panel alone draws', () => {
    const years = data('annee,demandes,delai\n2023,2340,12\n2024,2480,9')
    const bars = { mark: 'barX', x: '$panel', y: 'annee' }
    expect(plan({ alt: 'A', marks: [bars, { mark: 'text', x: '$panel', y: 'annee', text: 'annee' }], panels: [{ field: 'demandes' }, { field: 'delai' }] }, years)).toMatchObject({ panels: [
      { marks: [{}, { numericText: { field: 'annee', names: true } }, base] },
      { options: { marginLeft: 0, y: { axis: null } } },
    ] })
  })

  it('keeps the order of the rows on request, with panels too', () => {
    const bars = { mark: 'barX', x: '$panel', y: 'approche', sort: { y: null } }
    expect(plan({ alt: 'A', marks: [bars], panels: [{ field: 'scripts' }, { field: 'score' }] })).toMatchObject({ panels: [
      { marks: [{ options: { sort: { y: null } } }, base] },
      { marks: [{ options: { sort: { y: null } } }, base] },
    ] })
  })

  it('colors the categories with the tints of the theme kit, unless the description gives a range', () => {
    expect(plan({ alt: 'A', marks: [{ mark: 'dot', x: 'scripts', y: 'score', fill: 'approche' }] })).toMatchObject({ panels: [{ options: { color: { range: CATEGORY_COLORS } } }] })
    expect(plan({ alt: 'A', marks: [{ mark: 'dot', x: 'scripts', y: 'score', fill: 'approche' }], color: { range: ['#000091', 'red'] } })).toMatchObject({ panels: [{ options: { color: { range: ['#000091', 'red'] } } }] })
  })

  it('leaves a numeric color field to the scheme of Plot', () => {
    expect(plan({ alt: 'A', marks: [{ mark: 'dot', x: 'scripts', y: 'score', fill: 'lcp' }] })).toMatchObject({ panels: [{ options: {} }] })
  })

  it('reads a written color as a constant, and a field named as a color as a field', () => {
    expect(plan({ alt: 'A', marks: [{ mark: 'barX', x: 'scripts', fill: 'var(--palette-green-text)' }] })).toMatchObject({ panels: [{ marks: [{ options: { fill: 'var(--palette-green-text)' } }, base] }] })
    expect(plan({ alt: 'A', marks: [{ mark: 'barX', x: 'scripts', fill: 'red' }] })).toMatchObject({ panels: [{ marks: [{ options: { fill: { value: 'red' } } }, base] }] })
  })

  it.each([
    ['a field the data lacks', { alt: 'A', marks: [{ mark: 'barX', x: 'scrips' }] }, { code: 'unknown-field', field: 'scrips' }],
    ['$panel without panels', { alt: 'A', marks: [{ mark: 'barX', x: '$panel' }] }, { code: 'panel-without-panels' }],
    ['a sort with two panels, whose rows would not line up', { alt: 'A', marks: [{ mark: 'barX', x: '$panel', y: 'approche', sort: { y: '-x' } }], panels: [{ field: 'scripts' }, { field: 'score' }] }, { code: 'panel-sort' }],
    ['a panel on a field the data lacks', { alt: 'A', marks: [{ mark: 'barX', x: '$panel' }], panels: [{ field: 'poids' }] }, { code: 'unknown-field', field: 'poids' }],
  ])('returns an error for %s, without throwing', (_, props, error) => {
    expect(plan(props)).toEqual({ error })
  })

  it('holds data only: no function and no object other than plain ones', () => {
    const result = plan({
      alt: 'A',
      x: { label: null, grid: true },
      color: { legend: true },
      marks: [{ mark: 'barX', x: '$panel', y: 'approche', fill: 'approche', sort: null }, { mark: 'text', x: '$panel', y: 'approche', text: '$panel' }],
      panels: [{ field: 'scripts' }, { field: 'score' }],
    })
    expect('panels' in result).toBe(true)
    expect(plainValues(result)).toBe(true)
  })
})

describe('the props of Chart.vue', () => {
  it('declare the keys of the description, no more and no less', () => {
    const source = readFileSync(new URL('../../packages/charts/src/runtime/components/Chart.vue', import.meta.url), 'utf8')
    const props = /defineProps<\{([\s\S]*?)\n\}>\(\)/.exec(source)![1]!
    const names = [...props.matchAll(/^ {2}(\w+)\??:/gm)].map(match => match[1])
    expect(names.sort()).toEqual(Object.keys(chartSpecSchema.shape).sort())
  })
})

describe('a chart through the render pipeline of a slide', () => {
  it('gives Chart its description and the text of its data block', async () => {
    registerDeckExtension(CHARTS_EXTENSION)
    try {
      const ast = await parseMarkdown(['::Chart', '---', 'alt: Poids', 'marks:', '  - { mark: barX, x: scripts, y: approche }', '---', '```csv', 'approche,scripts', 'HTMX,54', '```', '::'].join('\n'))
      const [chart] = safeNodes(ast.body.children)
      expect(chart).toMatchObject({ tag: 'chart', props: { alt: 'Poids', marks: [{ mark: 'barX', x: 'scripts', y: 'approche' }] } })
      const pre = chart!.type === 'element' ? chart!.children.find(node => node.type === 'element' && node.tag === 'pre') : undefined
      // The slot renders the `pre` with its props: the component reads them from the VNode.
      const slot = [h('div', [h('pre', pre!.type === 'element' ? pre!.props : {})])]
      expect(chartCodeBlock(slot)).toBe('approche,scripts\nHTMX,54\n')
    }
    finally {
      resetDeckExtensions()
    }
  })

  it('reads no block in another language', () => {
    expect(chartCodeBlock([h('pre', { code: 'a', language: 'tsv' })])).toBeUndefined()
  })
})

describe('chartErrorMessage', () => {
  it('names the text alternative when it is missing, and the object that holds an unknown key', () => {
    expect(chartErrorMessage({ code: 'missing', path: 'alt' }, 'fr')).toBe(CHART_MESSAGES.alt.fr)
    expect(chartErrorMessage({ code: 'unknown-key', path: '', key: 'onclick' }, 'fr')).toBe('Le graphique ne lit pas la clé « onclick » : retirez-la ou corrigez son nom.')
    expect(chartErrorMessage({ code: 'unknown-key', path: 'marks.0', key: 'href' }, 'en')).toBe('The chart reads no key “href” in “marks.0”: remove it or fix its name.')
  })

  it('writes the fields of the error, in French for a language without messages', () => {
    expect(chartErrorMessage({ code: 'row-length', line: 4, expected: 2, found: 1 }, 'de')).toBe('La ligne 4 des données a 1 cellules, et l\'en-tête en nomme 2.')
  })

  it('has a message in French and in English for each code', () => {
    for (const [code, text] of Object.entries(CHART_MESSAGES))
      expect([code, Boolean(text.fr && text.en)]).toEqual([code, true])
  })
})
