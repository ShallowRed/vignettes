import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { checkDeck, componentAttributeMentions, splitSlides, unclosedBlocks, valueMentions } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { yamlHeads } from '../../packages/core/src/deck/yaml-attributes.ts'

const deck = (...body: string[]) => ['---', 'title: A', '---', '', '## Slide', '', ...body, ''].join('\n')

// The props the render parser of MDC gives the first component of the text.
// Its `validateProps` leaves out an `on…` attribute and a refused address,
// which the core keeps for its checks to report.
async function mdcProps(raw: string): Promise<Record<string, unknown>> {
  const ast = await parseMarkdown(raw)
  const first = ast.body.children.find(node => node.type === 'element' && node.tag !== 'h2')
  return first?.type === 'element' ? first.props ?? {} : {}
}

// The props the core reads for the same component.
function coreProps(raw: string): Record<string, string> {
  const first = componentAttributeMentions(raw)[0]
  return Object.fromEntries(componentAttributeMentions(raw)
    .filter(mention => mention.tag === first?.tag)
    .map(({ name, value }) => [name, value ?? '']))
}

const HEADS: Record<string, string[]> = {
  'a text, a number, a boolean and null': ['alt: Poids des scripts', 'height: 300', 'flag: true', 'empty:'],
  'a date, which stays a text': ['when: 2026-12-04'],
  'a colon and quotes in a value': ['alt: "Poids: 54 ko"', 'role: \'l\'\'autrice\'', 'note: Il dit "oui"'],
  'a dotted key': ['a.b: x', 'a.c: 2'],
  'an object and a list in flow style': ['sort: { y: x }', 'marks: [{ mark: barX, x: scripts }, { mark: text }]'],
  'an object and a list in block style': ['scale:', '  label: Score', '  grid: true', 'marks:', '  - mark: barX', '    x: scripts'],
  'a key written bound': ['":height": 300', '":size": { a: 1 }', '":list": [1, 2]', '":flag": true', '":none": null'],
  'a number as a key, large or small': ['a.999999999: 1', 'b: { 2024: x }', 'c: { 0: x, 999999999: y }', '":d.999999999": 1', 'e: [1, [2, 3], { f: [], g.h: 1 }]', 'g.0.h: x', 'i.0: x', 'i.length: 999999999', 'j: [x]', 'j.length: 999999999'],
  'a nested prototype key': ['data: { "__proto__": { polluted: true }, ok: 1 }'],
  'a block scalar holding a block line and a fence': ['caption: |', '  ::Note', '  ```', '  ::'],
}

describe('the YAML head of a block', () => {
  it.each(Object.entries(HEADS))('gives the props MDC gives: %s', async (_, head) => {
    const raw = deck('::Chart', '---', ...head, '---', 'Text', '::')
    expect(coreProps(raw)).toEqual(await mdcProps(raw))
  })

  // Without the patch of flat, `a`, `c` and `d` give a list of a billion cells.
  it('reads a number as the key of an object, and keeps a list when a dotted key writes inside it', () => {
    const head = ['a.999999999: 1', 'b: { 0: x, 50: y }', 'c.0: x', 'c.length: 999999999', 'd: [x, [y]]', 'd.length: 999999999']
    expect(coreProps(deck('::Chart', '---', ...head, '---', 'Text', '::'))).toEqual({
      ':a': '{"999999999":1}',
      ':b': '{"0":"x","50":"y"}',
      ':c': '{"0":"x","length":999999999}',
      ':d': '["x",["y"]]',
    })
  })

  it('keeps for the checks an event attribute that MDC leaves out', async () => {
    const raw = deck('::Chart', '---', 'onclick: alert(1)', '---', 'Text', '::')
    expect(await mdcProps(raw)).toEqual({})
    expect(coreProps(raw)).toEqual({ onclick: 'alert(1)' })
  })

  it('reads the head of an opening line with a label and attributes, the head winning', async () => {
    const raw = deck('::Chart[Label]{alt="from braces" title="kept"}', '---', 'alt: from the head', '---', 'Text', '::')
    expect(coreProps(raw)).toEqual(await mdcProps(raw))
    expect(coreProps(raw).alt).toBe('from the head')
  })

  it('reads an indented head at the indent of its block', async () => {
    const raw = deck('  ::Chart', '  ---', '  alt: inner', '  ---', '  Text', '  ::')
    expect(yamlHeads(raw).map(head => [head.block.name, head.attributes.map(attribute => attribute.name)])).toEqual([['Chart', ['alt']]])
    expect(coreProps(raw)).toEqual(await mdcProps(raw))
  })

  it('warns of a prop written bound between braces and in the head, which MDC gives one value', async () => {
    const raw = deck('::Quote{:author="1"}', '---', 'author: x', '---', 'Text', '::')
    expect(Object.keys(await mdcProps(raw))).toHaveLength(1)
    expect(checkDeck(raw).map(problem => 'kind' in problem && problem.kind)).toEqual(['duplicate'])
  })

  it('reads a head left open to the end of the text, as MDC does', async () => {
    const raw = deck('::Chart', '---', 'alt: x', 'height: 3')
    expect(coreProps(raw)).toEqual(await mdcProps(raw))
  })

  it('keeps the slide whole and reads no line of the head as prose', () => {
    const raw = deck('::Chart', '---', 'marks: [{ mark: barX, x: "https://x" }]', 'sort: { y: x }', '---', 'Text', '::')
    expect(splitSlides(raw, 'separator')).toHaveLength(1)
    expect(valueMentions(raw).filter(mention => mention.tag !== 'Chart')).toEqual([])
    expect(unclosedBlocks(raw)).toEqual([])
  })

  it('keeps a block line or a fence inside a block scalar out of the blocks', () => {
    const raw = deck('::Chart', '---', 'caption: |', '  ::', '  ```', '---', 'Text', '::', '', 'After')
    expect(unclosedBlocks(raw)).toEqual([])
    expect(yamlHeads(raw)[0]!.attributes[0]).toMatchObject({ name: 'caption', form: 'block' })
  })

  it('reads a `---` line elsewhere as before: a slide boundary', () => {
    const raw = deck('::Quote', 'Text', '---', '::', '', '---', '', '## Next')
    expect(yamlHeads(raw)).toEqual([])
  })

  it('places each attribute on its line, with its value and its form', () => {
    const raw = deck('::Quote', '---', 'author: Ada', 'role: "Autrice"', 'avatar: \'/a.png\'', 'size: { a: 1 }', '---', 'Text', '::')
    const [head] = yamlHeads(raw)
    expect(head!.attributes.map(({ name, line, column, form, valuePlace }) => ({ name, line, column, form, value: valuePlace && raw.split('\n')[valuePlace.line - 1]!.slice(valuePlace.column, valuePlace.column + valuePlace.length) })))
      .toEqual([
        { name: 'author', line: 9, column: 0, form: 'plain', value: 'Ada' },
        { name: 'role', line: 10, column: 0, form: 'double', value: '"Autrice"' },
        { name: 'avatar', line: 11, column: 0, form: 'single', value: '\'/a.png\'' },
        { name: ':size', line: 12, column: 0, form: 'block', value: undefined },
      ])
  })
})

describe('the check of a YAML head', () => {
  const problems = (raw: string) => checkDeck(raw).map(problem => [problem.check, problem.severity, problem.line, 'kind' in problem ? problem.kind : 'reason' in problem ? problem.reason : undefined])

  it('checks an attribute of the head as one between braces, on its line', () => {
    const braces = deck('::Quote{writer="Ada"}', 'Text', '::')
    const head = deck('::Quote', '---', 'writer: Ada', '---', 'Text', '::')
    expect(problems(braces)).toEqual([['component-attribute', 'warning', 7, 'unknown']])
    expect(problems(head)).toEqual([['component-attribute', 'warning', 9, 'unknown']])
  })

  it('refuses a value of the head as one between braces', () => {
    const raw = deck('::Quote', '---', 'avatar: "javascript:alert(1)"', '---', 'Text', '::')
    expect(problems(raw)).toContainEqual(['refused', 'error', 9, 'url'])
  })

  it('finds the attribute a component needs in its head', () => {
    expect(problems(deck('::Image', '---', 'src: /a.png', '---', '::'))).toEqual([])
  })

  it('warns of an attribute written between braces and in the head', () => {
    expect(problems(deck('::Quote{author="Ada"}', '---', 'author: Grace', '---', 'Text', '::'))).toEqual([['component-attribute', 'warning', 7, 'duplicate']])
  })

  // Nine levels of ten aliases, which repeat the first value a billion times.
  const NESTED = ['a0: &a0 []', ...Array.from({ length: 9 }, (_, level) => `a${level + 1}: &a${level + 1} [${Array.from({ length: 10 }).fill(`*a${level}`).join(', ')}]`)]

  it.each([
    ['an alias', ['x: &x 1', 'y: *x'], 10, 3],
    ['an alias without its anchor, as in a text in italics', ['role: A', 'author: *Ada*'], 10, 8],
    ['aliases inside one another', NESTED, 10, 9],
    ['a value without a text', ['role: A', '":author": { toString: 1 }'], 10, 0],
    ['a value without a text under a dotted key', ['role: A', '":author.toString": 1'], 10, 0],
  ])('reports %s, on which the render throws', async (_, head, line, column) => {
    const raw = deck('::Quote', '---', ...head, '---', 'Text', '::')
    await expect(parseMarkdown(raw)).rejects.toThrow()
    expect(checkDeck(raw).filter(problem => problem.severity === 'error')).toEqual([expect.objectContaining({ check: 'malformed', reason: 'yaml', line, column })])
  })

  it('reports an alias of the frontmatter, on which the render throws', async () => {
    for (const keys of [['x: &x 1', 'y: *x'], NESTED]) {
      const raw = ['---', 'title: A', ...keys, '---', '', '## Slide', ''].join('\n')
      await expect(parseMarkdown(raw)).rejects.toThrow()
      expect(checkDeck(raw)).toEqual([expect.objectContaining({ check: 'frontmatter', severity: 'error' })])
    }
  })

  it('reports a key written twice in one map, on the second', () => {
    expect(problems(deck('::Quote', '---', 'author: Ada', 'role: A', 'author: Grace', '---', 'Text', '::'))).toEqual([['malformed', 'error', 11, 'yaml']])
    expect(problems(deck('::Quote', '---', 'author: Ada', 'role: { a: 1, b: { a: 1 }, a: 2 }', '---', 'Text', '::'))).toEqual([['malformed', 'error', 10, 'yaml']])
  })

  it('reads a YAML of many keys in a bounded time', async () => {
    const keys = Array.from({ length: 60_000 }, (_, index) => `data-${index}: x`)
    const start = performance.now()
    expect(problems(deck('::Quote', '---', ...keys, '---', 'Text', '::'))).toEqual([])
    expect((await parseMarkdown(['---', ...keys, '---', ''].join('\n'))).data).toHaveProperty('data-59999', 'x')
    expect(performance.now() - start).toBeLessThan(10_000)
  }, 30_000)

  it('reports a head that YAML cannot read, and one left open', () => {
    expect(problems(deck('::Quote', '---', 'author: [Ada', '---', 'Text', '::'))).toContainEqual(['malformed', 'error', 9, 'yaml'])
    expect(problems(deck('::Quote', '---', 'author', '---', 'Text', '::'))).toContainEqual(['malformed', 'error', 9, 'yaml'])
    // The head takes in the rest of the text, the closing line of the block included.
    expect(problems(deck('::Quote', '---', 'author: Ada', 'Text', '::'))).toEqual([['unclosed', 'error', 7, undefined], ['malformed', 'error', 8, 'yaml']])
  })
})
