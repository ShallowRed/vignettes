import type { MDCElement, MDCNode, MDCRoot } from '@nuxtjs/mdc'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { registerDeckComponents, resetDeckComponents } from '@vignettes/core/deck'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { keepKnownComponents, safeNodes, unknownComponents, withoutHeadingId } from '../../packages/nuxt/src/runtime/utils/slide-rendering.ts'

function el(tag: string, children: MDCNode[] = [], props: Record<string, unknown> = {}): MDCElement {
  return { type: 'element', tag, props, children }
}
const text = (value: string): MDCNode => ({ type: 'text', value })
const root = (...children: MDCNode[]): MDCRoot => ({ type: 'root', children })

describe('keepKnownComponents', () => {
  it('keeps a registered component, whatever the case and hyphens of its name', () => {
    const tree = root(el('quote', [text('a')], { author: 'b' }), el('two-columns', [text('c')]))
    expect(keepKnownComponents(tree, ['Quote', 'TwoColumns'])).toEqual(tree)
  })

  it('replaces an unknown component with a block holding its content', () => {
    const tree = root(el('tabs', [el('h3', [text('JS')]), el('pre', [text('code')])], { active: '1' }))
    expect(keepKnownComponents(tree, ['Quote'])).toEqual(
      root(el('div', [el('h3', [text('JS')]), el('pre', [text('code')])])),
    )
  })

  it('keeps an unknown inline component inline', () => {
    const tree = root(el('p', [text('a '), el('badge', [text('b')])]))
    expect(keepKnownComponents(tree, [])).toEqual(root(el('p', [text('a '), el('span', [text('b')])])))
  })

  it('names an unknown component for the author when it receives a label, a block with its label', () => {
    const label = (name: string) => `Unknown: ${name}`
    const tree = root(el('callout', [el('p', [text('a '), el('badge', [text('b')])])]))
    expect(keepKnownComponents(tree, [], { label })).toEqual(root(el('div', [
      el('p', [text('a '), el('span', [text('b')], { 'data-unknown-component': 'badge' })]),
    ], { 'data-unknown-component': 'callout', 'data-unknown-label': 'Unknown: Callout' })))
  })

  it('turns the named slots of an unknown component into its content', () => {
    const tree = root(el('callout', [el('template', [el('p', [text('title')])], { 'v-slot:title': '' }), el('p', [text('body')])]))
    expect(keepKnownComponents(tree, [])).toEqual(root(el('div', [el('p', [text('title')]), el('p', [text('body')])])))
  })

  it('groups an inline code with the punctuation next to it', () => {
    const code = (value: string) => el('code', [text(value)])
    const group = (...children: MDCNode[]) => el('span', children, { class: 'code-group' })
    const tree = root(
      el('p', [text('lance '), code('a'), text(', puis '), code('b'), text('.')]),
      el('li', [text('le thème ('), code('c'), text(') et « '), code('d'), text(' » : '), code('e'), text(' :')]),
      el('p', [code('f'), text(' suivi')]),
      el('pre', [code('g'), text('.')]),
    )
    expect(keepKnownComponents(tree, [])).toEqual(root(
      el('p', [text('lance '), group(code('a'), text(',')), text(' puis '), group(code('b'), text('.'))]),
      el('li', [text('le thème '), group(text('('), code('c'), text(')')), text(' et '), group(text('« '), code('d'), text(' »')), text(' : '), group(code('e'), text(' :'))]),
      el('p', [code('f'), text(' suivi')]),
      el('pre', [code('g'), text('.')]),
    ))
  })

  it('keeps html elements and the inside of an svg', () => {
    const tree = root(el('svg', [el('path', [], { d: 'M0 0' })]), el('table', [el('tr', [el('td', [text('1')])])]))
    expect(keepKnownComponents(tree, [])).toEqual(tree)
  })
})

describe('unknownComponents', () => {
  it('names once each component that keepKnownComponents replaces', () => {
    const tree = root(el('quote', [el('callout', [text('a')])]), el('p', [el('badge', [text('b')]), el('callout', [])]), el('svg', [el('path', [])]))
    expect(unknownComponents(tree, ['Quote'])).toEqual(['callout', 'badge'])
  })
})

describe('safeNodes, an object attribute', () => {
  beforeEach(() => registerDeckComponents([{
    name: 'Demo',
    attributes: [
      { name: 'marks', object: true, description: { fr: 'Marques.', en: 'Marks.' } },
      { name: 'data', object: true, description: { fr: 'Données.', en: 'Data.' } },
      { name: 'alt', description: { fr: 'Texte.', en: 'Text.' } },
    ],
  }]))
  afterEach(() => resetDeckComponents())

  async function demoProps(markdown: string) {
    const ast = await parseMarkdown(markdown)
    const [demo] = safeNodes(ast.body.children)
    return demo?.type === 'element' ? demo.props : undefined
  }

  it('gives the component the object that the YAML head writes', async () => {
    expect(await demoProps('::Demo\n---\nalt: Poids\nmarks: [{ mark: barX, x: scripts }]\n---\n::'))
      .toEqual({ alt: 'Poids', marks: [{ mark: 'barX', x: 'scripts' }] })
  })

  it('takes the prototype keys out of a bound text', async () => {
    expect(await demoProps('::Demo{:marks=\'[{"__proto__": {"x": 1}, "constructor": {"x": 1}, "y": 2}]\'}\n::')).toEqual({ marks: [{ y: 2 }] })
    expect(Object.prototype).not.toHaveProperty('x')
  })

  it('leaves out an object under a key written `:name`, which MDC writes `[object Object]`', async () => {
    expect(await demoProps('::Demo\n---\n":data": { ok: 1 }\n---\n::')).toEqual({})
  })

  it('leaves out an object given to a text attribute, and a text given to an object attribute', async () => {
    expect(await demoProps('::Demo\n---\nalt: { a: 1 }\nmarks: barX\n---\n::')).toEqual({})
  })
})

describe('withoutHeadingId', () => {
  it('leaves out the id of the heading and keeps its text', () => {
    const header = { type: 'root', children: [{ type: 'element', tag: 'h2', props: { id: 'pile-verticale' }, children: [{ type: 'text', value: 'Pile verticale' }] }] }
    const slide = withoutHeadingId({ header, body: { type: 'root', children: [] } })
    expect(slide.header).toEqual({ type: 'root', children: [{ type: 'element', tag: 'h2', props: {}, children: [{ type: 'text', value: 'Pile verticale' }] }] })
  })
})
