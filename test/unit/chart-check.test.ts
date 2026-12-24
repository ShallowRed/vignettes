import { CHARTS_EXTENSION } from '@vignettes/charts/extension'
import { checkDeck, problemCode, registerDeckExtension, resetDeckExtensions } from '@vignettes/core/deck'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CHART_CHECK } from '../../packages/charts/src/chart-check.ts'

beforeAll(() => registerDeckExtension(CHARTS_EXTENSION))
afterAll(() => resetDeckExtensions())

const MARKS = 'marks: [{ mark: barX, x: b, y: a }]'
// The block opens on line 7, its head on line 8, its first attribute on line 9.
const deck = (head: string[], rows?: string[]) => ['---', 'title: A', '---', '', '## Slide', '', '::Chart', '---', ...head, '---', ...(rows ? ['```csv', ...rows, '```'] : []), '::', ''].join('\n')
const found = (raw: string) => checkDeck(raw).map(problem => [problemCode(problem), problem.severity, problem.line])

describe('the check of the charts', () => {
  it.each([
    ['an unknown mark', ['alt: A', 'marks: [{ mark: pie, x: b }]'], ['a,b', 'x,1'], 'chart-description', 10],
    ['an unknown key of a mark', ['alt: A', 'marks: [{ mark: barX, href: b }]'], ['a,b', 'x,1'], 'chart-description', 10],
    ['a value outside the list', ['alt: A', MARKS, 'x: { type: cubic }'], ['a,b', 'x,1'], 'chart-description', 11],
    ['a field the data lacks', ['alt: A', 'marks: [{ mark: barX, x: c, y: a }]'], ['a,b', 'x,1'], 'chart-description', 10],
    ['$panel without panels', ['alt: A', 'marks: [{ mark: barX, x: $panel, y: a }]'], ['a,b', 'x,1'], 'chart-description', 10],
    ['a sort with panels', ['alt: A', 'marks: [{ mark: barX, x: $panel, y: a, sort: { y: x } }]', 'panels: [{ field: b }, { field: b }]'], ['a,b', 'x,1'], 'chart-description', 10],
    ['no data', ['alt: A', MARKS], undefined, 'chart-data', 7],
    ['a header alone', ['alt: A', MARKS], ['a,b'], 'chart-data', 7],
    ['an empty name', ['alt: A', MARKS], ['a,', 'x,1'], 'chart-data', 13],
    ['a name written twice', ['alt: A', MARKS], ['a,a', 'x,1'], 'chart-data', 13],
    ['a short row after a cell on two lines', ['alt: A', MARKS], ['a,b', '"x', 'y",1', 'z'], 'chart-data', 16],
    ['two decimal marks', ['alt: A', MARKS], ['a,b', 'x,1.5', 'y,"1,5"'], 'chart-data', 13],
  ] as [string, string[], string[] | undefined, string, number][])('refuses %s, on its line', (_, head, rows, code, line) => {
    expect(found(deck(head, rows))).toEqual([[code, 'error', line]])
  })

  it('gives the message the slide shows, in French and in English', () => {
    expect(checkDeck(deck(['alt: A', MARKS], ['a,b', 'x']))).toMatchObject([{ message: { fr: 'La ligne 2 des données a 1 cellules, et l\'en-tête en nomme 2.', en: 'Line 2 of the data has 1 cells, and the header names 2.' }, column: 0, length: 1 }])
  })

  it('leaves a missing alt or marks to the warning of a required attribute, and still reads the rest without alt', () => {
    expect(found(deck([MARKS], ['a,b', 'x,1']))).toEqual([['component-attribute', 'warning', 7]])
    expect(found(deck(['alt: A'], ['a,b', 'x']))).toEqual([['component-attribute', 'warning', 7]])
    expect(found(deck([MARKS], ['a,b', 'x']))).toEqual([['component-attribute', 'warning', 7], ['chart-data', 'error', 13]])
  })

  it('accepts the order of the rows, with panels too', () => {
    expect(found(deck(['alt: A', 'marks: [{ mark: barY, x: a, y: b, sort: { x: null } }]'], ['a,b', 'x,1']))).toEqual([])
    expect(found(deck(['alt: A', 'marks: [{ mark: barX, x: $panel, y: a, sort: { y: null } }]', 'panels: [{ field: b }, { field: b }]'], ['a,b', 'x,1']))).toEqual([])
  })

  it('finds nothing in the example the editor inserts', () => {
    const example = CHARTS_EXTENSION.components![0]!.example!.content![0] as { fr: string, en: string }
    for (const content of [example.fr, example.en])
      expect(found(`---\ntitle: A\n---\n\n## Slide\n\n::Chart\n${content.replace(/\$\{([^}]*)\}/g, '$1')}\n::\n`)).toEqual([])
  })

  it('reads a text of the largest deck in a bounded time', () => {
    const place = { line: 1, column: 0, length: 7 }
    const check = (marks: unknown[], panels: unknown[] | undefined, text: string) => CHART_CHECK.problems({
      ...place,
      component: 'Chart',
      attributes: new Map(Object.entries({ marks, ...(panels && { panels }) }).map(([name, value]) => [name, { ...place, value }])),
      code: [{ language: 'csv', text, line: 2 }],
    })
    const mark = { mark: 'dot', x: 'b', y: 'a' }
    const start = performance.now()
    check([mark], undefined, `${Array.from({ length: 200_000 }, (_, index) => index.toString(36)).join(',')}\n1`)
    check([mark], undefined, `a,b${'\n'.repeat(990_000)}x`)
    check(Array.from({ length: 20_000 }).fill(mark), Array.from({ length: 20_000 }).fill({ field: 'b' }), 'a,b\nx,1')
    for (let count = 0; count < 400; count++)
      check(Array.from({ length: 50 }).fill({ ...mark, x: '$panel' }), Array.from({ length: 100 }).fill({ field: 'b' }), `a,b\n${'x,1\n'.repeat(50)}`)
    expect(performance.now() - start).toBeLessThan(8000)
  })
})
