import type { ChartData } from '../../packages/charts/src/runtime/data.ts'
import { describe, expect, it } from 'vitest'
import { readChartData } from '../../packages/charts/src/runtime/data.ts'
import { CATEGORY_COLORS, chartPlan, readChartSpec } from '../../packages/charts/src/runtime/spec.ts'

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
    ['a key outside the list', { alt: 'A', marks: [{ mark: 'barX' }], onclick: 'x' }, ''],
    ['a mark outside the list', { alt: 'A', marks: [{ mark: 'image' }] }, 'marks.0.mark'],
    ['a link written in a mark', { alt: 'A', marks: [{ mark: 'barX', x: 'scripts', href: 'scripts' }] }, 'marks.0'],
    ['a color written as url(…)', { alt: 'A', marks: [{ mark: 'barX' }], color: { range: ['url(#a)'] } }, 'color.range.0'],
    ['a chart without alt', { marks: [{ mark: 'barX' }] }, 'alt'],
    ['a chart without marks', { alt: 'A', marks: [] }, 'marks'],
  ])('refuses %s', (_, props, path) => {
    expect(readChartSpec(props)).toMatchObject({ error: { code: 'invalid', path } })
  })
})

describe('chartPlan', () => {
  it('draws the marks on the fields, and gives a mark without a color the accent of the theme', () => {
    expect(plan({ alt: 'A', marks: [{ mark: 'barX', x: 'scripts', y: 'approche' }] })).toEqual({ panels: [{
      options: {},
      marks: [{ mark: 'barX', options: { x: 'scripts', y: 'approche', fill: 'var(--accent)' } }],
      numericScales: ['x'],
      categories: { scale: 'y', count: 2 },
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
      { title: 'Scripts', subtitle: 'en ko', options: { marginLeft: 120 }, categories: { scale: 'y', count: 2 }, marks: [{ options: { x: 'scripts' } }, { options: { text: 'scripts' }, numericText: 'scripts' }] },
      { title: 'LCP', options: { marginLeft: 0, y: { axis: null } }, marks: [{ options: { x: 'lcp' } }, { numericText: 'lcp' }] },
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
    expect(plan({ alt: 'A', marks: [{ mark: 'barX', x: 'scripts', fill: 'var(--palette-green-text)' }] })).toMatchObject({ panels: [{ marks: [{ options: { fill: 'var(--palette-green-text)' } }] }] })
    expect(plan({ alt: 'A', marks: [{ mark: 'barX', x: 'scripts', fill: 'red' }] })).toMatchObject({ panels: [{ marks: [{ options: { fill: { value: 'red' } } }] }] })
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
