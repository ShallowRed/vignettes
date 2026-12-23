import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { CHARTS_EXTENSION } from '@vignettes/charts/extension'
import { checkDeck, problemCode, registerDeckExtension, resetDeckExtensions } from '@vignettes/core/deck'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { h } from 'vue'
import { chartCodeBlock } from '../../packages/charts/src/runtime/content.ts'
import { readChartData } from '../../packages/charts/src/runtime/data.ts'
import { chartPlan, chartSpecSchema, readChartSpec } from '../../packages/charts/src/runtime/spec.ts'
import { checkedBlocks } from '../../packages/core/src/deck/checked-blocks.ts'
import { safeNodes } from '../../packages/nuxt/src/runtime/utils/slide-rendering.ts'

type Node = ReturnType<typeof safeNodes>[number]

const CSV = ['```csv', 'a,b', 'x,1', '```']
const BROKEN_CSV = ['```csv', 'a,b', 'x', '```']
const HEAD = ['---', 'alt: A', 'marks: [{ mark: barX, x: b, y: a }]', '---']
const indent = (spaces: number, lines: string[]) => lines.map(line => ' '.repeat(spaces) + line)
const deck = (lines: string[], end = '\n') => ['---', 'title: A', '---', '', '## Slide', '', ...lines, ''].join(end)
const chart = (...content: string[]) => ['::Chart', ...HEAD, ...content, '::']
const head = (...lines: string[]) => ['::Chart', ...HEAD.slice(0, -1), ...lines, '---', ...CSV, '::']

const kebab = (name: string) => name.replace(/\B[A-Z]/g, '-$&').toLowerCase()

function find(nodes: readonly Node[], tag: string): Extract<Node, { type: 'element' }> | undefined {
  for (const node of nodes) {
    if (node.type !== 'element')
      continue
    const found = node.tag === tag ? node : find(node.children as Node[], tag)
    if (found)
      return found
  }
  return undefined
}

// A component keeps its slot content in functions, which `chartCodeBlock` does not enter.
function vnodes(nodes: readonly Node[]): unknown[] {
  return nodes.flatMap(node => node.type !== 'element'
    ? []
    : /^(?:box|notes|template)$/.test(node.tag) ? [h('div')] : [h(node.tag, node.props, vnodes(node.children as Node[]) as [])])
}

/** Whether the slide draws the chart: the props reach `Chart` as Vue gives them, by the name of the prop or its hyphenated form. */
async function drawn(raw: string): Promise<boolean> {
  const ast = await parseMarkdown(raw)
  const node = find(safeNodes(ast.body.children), 'chart')
  if (!node)
    return false
  const props: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(node.props ?? {})) {
    const prop = Object.keys(chartSpecSchema.shape).find(key => key === name || kebab(key) === name)
    if (prop)
      props[prop] = value
  }
  const description = readChartSpec(props)
  const data = readChartData(chartCodeBlock(vnodes(node.children as Node[])) ?? '')
  return 'spec' in description && 'data' in data && 'panels' in chartPlan(description.spec, data.data)
}

const codes = (raw: string) => checkDeck(raw).filter(problem => problem.check === 'extension').map(problemCode)

beforeAll(() => registerDeckExtension(CHARTS_EXTENSION))
afterAll(() => resetDeckExtensions())

const READ: Record<string, (csv: string[]) => string[]> = {
  'a block alone': csv => chart(...csv),
  'tildes': ([, ...rows]) => chart('~~~csv', ...rows.slice(0, -1), '~~~'),
  'a file name after the language': ([, ...rows]) => chart('```csv [data.csv]', ...rows),
  'highlighted lines after the language': ([, ...rows]) => chart('```csv{1}', ...rows),
  'a space before the language': ([, ...rows]) => chart('``` csv', ...rows),
  'blank lines around the code': csv => chart('', ...csv, ''),
  'indented code': csv => chart(...indent(2, csv)),
  'another language first': csv => chart('```js', 'z', '```', ...csv),
  'a block in another': csv => [':::Columns', ...chart(...csv), ':::'],
  'an indented block in another': csv => [':::Columns', ...indent(2, chart(...csv)), ':::'],
  'a block indented by four spaces in two others': csv => ['::::Columns', ...indent(2, [':::Column', ...indent(2, chart(...csv)), ':::']), '::::'],
  'spaces after the name': csv => ['::Chart  ', ...HEAD, ...csv, '::'],
  'attributes in braces': csv => ['::Chart{height="300"}', ...HEAD, ...csv, '::'],
}

describe('the blocks a check reads', () => {
  it.each(Object.entries(READ))('reads as the slide does: %s', async (_, write) => {
    for (const end of ['\n', '\r\n']) {
      expect([await drawn(deck(write(CSV), end)), codes(deck(write(CSV), end))]).toEqual([true, []])
      expect([await drawn(deck(write(BROKEN_CSV), end)), codes(deck(write(BROKEN_CSV), end))]).toEqual([false, ['chart-data']])
    }
  })

  it.each([
    ['code in a quote', chart(...CSV.map(line => `> ${line}`))],
    ['code in a list', chart('- item', '', ...indent(2, CSV))],
    ['an earlier block in a comment', chart('<!--', ...BROKEN_CSV, '-->', '', ...CSV)],
    ['an earlier block in a nested component', ['::::Chart', ...HEAD, ':::Box', ...BROKEN_CSV, ':::', '', ...CSV, '::::']],
    ['an encoded language', chart('```c&#115;v', ...CSV.slice(1))],
    ['a tab in the name of a field', ['::Chart', '---', 'alt: A', 'marks: [{ mark: barX, x: b, y: "a   c" }]', '---', '```csv', 'a\tc,b', 'x,1', '```', '::']],
    ['JSON between single quotes in braces', ['::Chart{:panels=\'[{"field":"b"}]\'}', '---', 'alt: A', 'marks: [{ mark: barX, x: $panel, y: a }]', '---', ...CSV, '::']],
    ['a name Vue does not give the prop', head('marginleft: foo')],
    ['a name in another case', head('X: { foo: 1 }')],
    ['an attribute written twice, hyphenated', head('marginLeft: 40', 'margin-left: -4')],
    ['an attribute written twice in braces', ['::Chart{:height="200" height="-3"}', ...HEAD, ...CSV, '::']],
    ['an attribute the component does not declare', head('colour: red')],
    ['a number as a title', head('title: 2024', 'x: { label: 2024 }')],
    ['a number as the field and the title of a panel', ['::Chart', '---', 'alt: A', 'marks: [{ mark: barX, x: $panel, y: a }]', 'panels: [{ field: 2024, title: 2024 }]', '---', '```csv', 'a,2024', 'x,1', '```', '::']],
    ...['1e3', '.5', '5.', '+300', ' 300 ', '0x10'].map(height => [`the height "${height}" in braces`, [`::Chart{height="${height}"}`, ...HEAD, ...CSV, '::']] as [string, string[]]),
    ['a carriage return after the language', chart('```csv\ra,b', 'x,1', '```')],
    ['inline code between three backticks', chart('```note``` text', '', ...CSV)],
    ['a dotted key', head('x.grid: true')],
  ])('refuses no chart that the slide draws: %s', async (_, lines) => {
    expect([await drawn(deck(lines)), codes(deck(lines))]).toEqual([true, []])
  })

  it.each([
    ['in a comment', ['<!--', ...chart(...BROKEN_CSV), '-->']],
    ['in a comment, between blank lines', ['<!--', '', ...chart(...BROKEN_CSV), '', '-->']],
    ['in a comment of a list item', ['- <!--', ...indent(2, [...chart(...BROKEN_CSV), '-->'])]],
    ['in a comment after a tag', ['<div><!--', ...chart(...BROKEN_CSV), '--></div>']],
    ['whose code holds a carriage return', chart('```csv', 'a,b\rx,1\rz', '```')],
    ['open to the end of the text', chart(...BROKEN_CSV).slice(0, -1)],
    ['closed by the line of an outer block', [':::Columns', ...chart(...BROKEN_CSV).slice(0, -1), ':::']],
    ['with an unreadable head', ['::Chart', '---', 'marks: [', '---', ...CSV, '::']],
    ['with text after its name', ['::Chart {height="x"}', ...HEAD, ...BROKEN_CSV, '::']],
  ])('leaves out a block %s', (_, lines) => {
    expect(codes(deck(lines))).toEqual([])
  })

  it('reads a block after a comment', () => {
    expect(codes(deck(['<!-- a -->', '', '<!--', 'b', '-->', '', 'A `<!--`', '', ...chart(...BROKEN_CSV)]))).toEqual(['chart-data'])
  })

  it('gives the attributes by their declared name and the code, each with its place', () => {
    const [block] = checkedBlocks(deck(['::Chart{:margin-left="30" class="wide"}', ...HEAD, ...CSV, '::']), new Set(['Chart']))
    expect(block).toMatchObject({ component: 'Chart', line: 7, column: 0, length: 7, code: [{ language: 'csv', text: 'a,b\nx,1\n', line: 13 }] })
    expect([...block!.attributes]).toEqual([
      ['marginLeft', { value: 30, line: 7, column: 8, length: 17 }],
      ['alt', { value: 'A', line: 9, column: 0, length: 6 }],
      ['marks', { value: [{ mark: 'barX', x: 'b', y: 'a' }], line: 10, column: 0, length: 35 }],
    ])
  })
})
