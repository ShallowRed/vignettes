import type { MDCElement, MDCNode, MDCRoot } from '@nuxtjs/mdc'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { checkDeck, isDeckUrl, isRefusedElement, PARAGRAPH_BRACKET_LIMIT, REFUSED_ATTRIBUTES, slowParagraph, urlKindOf } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { parseSettled } from '../../packages/nuxt/src/runtime/utils/settled-parse.ts'
import { headingParser } from '../../packages/nuxt/src/runtime/utils/slide-ast.ts'
import { keepKnownComponents, knownComponentNames } from '../../packages/nuxt/src/runtime/utils/slide-rendering.ts'

// A deck that tries every way of placing a script in the studio page, as the
// author of a deck can write it.
const HOSTILE = `# Titre

:layout{name="media-right" :src="storybook"}

::Iframe{src="javascript:alert(1)"}
::

::Iframe{:src="storybook"}
::

::Iframe{:src='"javascript:alert(2)"'}
::

::Iframe{src="data:application/xhtml+xml,<x/>"}
::

::StoryFrame{src="vbscript:msgbox(1)"}
::

[link](javascript:alert(3)) [bound]{:href="storybook"} [object]{v-bind="reveal"}

<a data-preview-link="javascript:alert(4)" href="//evil.example">brut</a>

<iframe src="https://evil.example"></iframe>

<meta http-equiv="refresh" content="0;url=https://evil.example">

<style>@import url(https://evil.example/a.css);</style>

<form action="https://evil.example"><button>Envoyer</button></form>

<div id="over" popover="auto">couvre</div> <button popovertarget="over">Ouvrir</button> <input type="password">

[porteur]{popover="auto" ^popover="auto" contentEditable="true" autofocus accesskey="s"} :button[Ouvrir]{popoverTarget="over"}

<dialog open>Connexion</dialog> <select><option>a</option></select> <textarea>x</textarea>

<input type="checkbox"> <input type="checkbox" checked>

- [x] fait
- [ ] à faire

<svg><foreignObject><input type="password" popover="auto"></foreignObject></svg>

<svg><a :href="storybook"><text>svg</text></a></svg>

{{ $route.matched.0.instances.default.$el.ownerDocument.defaultView.alert }} {{ title }}

:quicklink{text="Retour" href="javascript:alert(5)"}

:slide-background{image="javascript:alert(6)"}
`

function elements(nodes: MDCNode[]): MDCElement[] {
  return nodes.flatMap(node => node.type === 'element' ? [node, ...elements(node.children)] : [])
}

describe('a hostile deck', async () => {
  const [slide] = await headingParser.parse(HOSTILE)
  const found = elements(slide!.body.children)

  it('gives no address outside the rule', () => {
    for (const element of found) {
      for (const [name, value] of Object.entries(element.props ?? {})) {
        if (urlKindOf(element.tag, name))
          expect(isDeckUrl(value, urlKindOf(element.tag, name)), `${element.tag} ${name}=${value}`).toBe(true)
      }
    }
    expect(slide!.quicklink).toBeUndefined()
    expect(slide!.backgroundImage).toBeUndefined()
  })

  it('keeps no bound attribute and no directive', () => {
    const names = found.flatMap(element => Object.keys(element.props ?? {}))
    expect(names.filter(name => /^(?::|v-bind|v-on|@|v-model)/.test(name))).toEqual([])
  })

  it('keeps no refused element, and draws a raw iframe with the Iframe component', () => {
    const tags = found.map(element => element.tag)
    expect(tags.filter(tag => tag !== 'input' && isRefusedElement(tag))).toEqual([])
    const frames = found.filter(element => element.tag === 'iframe').map(element => element.props)
    expect(frames).toContainEqual({ src: 'https://evil.example' })
    expect(frames.filter(props => props && 'src' in props && !String(props.src).startsWith('https://'))).toEqual([])
  })

  it('keeps no attribute that opens an element over the page or takes its focus', () => {
    const names = found.flatMap(element => Object.keys(element.props ?? {}).map(name => name.toLowerCase().replace(/[^a-z]/g, '')))
    expect(names.filter(name => REFUSED_ATTRIBUTES.has(name))).toEqual([])
  })

  it('draws the boxes of a task list, disabled, as its only fields', () => {
    expect(found.filter(element => element.tag === 'input').map(element => element.props)).toEqual([
      { type: 'checkbox', disabled: true, checked: true },
      { type: 'checkbox', disabled: true },
    ])
  })

  it('keeps a binding that reads the deck data, and drops one that reaches the page', () => {
    const bindings = found.filter(element => element.tag === 'binding').map(element => element.props?.value)
    expect(bindings).toEqual(['title'])
  })

  it('stays safe when the renderer receives a tree the parser did not filter', () => {
    const tree: MDCRoot = {
      type: 'root',
      children: [
        { type: 'element', tag: 'iframe', props: { ':src': 'storybook', '__ignoreMap': '' }, children: [] },
        { type: 'element', tag: 'a', props: { 'href': '#', 'v-bind': 'reveal' }, children: [] },
        { type: 'element', tag: 'binding', props: { value: '$doc.$route.fullPath' }, children: [] },
      ],
    }
    expect(keepKnownComponents(tree, knownComponentNames()).children).toEqual([
      { type: 'element', tag: 'iframe', props: {}, children: [] },
      { type: 'element', tag: 'a', props: { href: '#' }, children: [] },
      { type: 'text', value: '' },
    ])
  })
})

describe('the check of a deck, compared with its render', () => {
  const FIELDS = new Set(['input', 'button', 'select', 'textarea', 'dialog', 'option', 'style', 'link'])

  /** The refused elements that the parser of MDC reads in a text, before the slide leaves them out. */
  async function read(raw: string): Promise<string[]> {
    const { body } = await parseMarkdown(raw)
    return elements(body.children).filter(({ tag, props }) => FIELDS.has(tag) && !props?.disabled).map(({ tag }) => tag)
  }

  it.each([
    'Un lien :link: ici',
    'Du code :\n\n    <button>Envoyer</button>',
    '![capture du champ <input>](/a.png)',
    '![un :input ici](/a.png "<button>")',
    '[lien](/a "<button>")',
    '<div title="<button>">a</div>',
    '<div title=":input">a</div>',
    'Si 1 <select et 2> 3',
    'Si a <button= b>',
    '\\<button> et `<select>`',
    '- [ ] à faire\n- [x] fait',
    'Le rapport 1:button',
    '[a]{title=":input <button>"}',
  ])('finds nothing in %j, where the render drops nothing', async (raw) => {
    expect(await read(raw)).toEqual([])
    expect(checkDeck(raw).filter(problem => problem.check === 'refused')).toEqual([])
  })

  it.each([
    ['<button>Envoyer</button>', 'button'],
    ['Un texte <input type="text" title="a>b"> ici', 'input'],
    ['<BUTTON type=submit>a</BUTTON>', 'button'],
    [':input{type="password"}', 'input'],
    ['Ici :button[ok].', 'button'],
    ['::Dialog\ntexte\n::', 'dialog'],
    ['- <select><optgroup></optgroup></select>', 'select'],
    ['[<textarea></textarea>](/a)', 'textarea'],
    ['<style>a {}</style>', 'style'],
  ])('finds the element that the render drops in %j', async (raw, name) => {
    expect(await read(raw)).toContain(name)
    expect(checkDeck(raw).filter(problem => problem.check === 'refused')).toContainEqual(expect.objectContaining({ name, reason: 'element' }))
  })
})

describe('a legitimate deck', () => {
  it('keeps its bound literals and its addresses', async () => {
    const [slide] = await headingParser.parse([
      '# Titre',
      ':::Scheme{:fragments="false"}',
      '::Step{n="1" :step="2"}',
      '::',
      ':::',
      '::Image{src="data:image/png;base64,iVBORw0KGgo=" :preview="true"}',
      '::',
      '[docs](https://example.com) ![a](/a.png)',
    ].join('\n'))
    const found = elements(slide!.body.children)
    expect(found.find(element => element.tag === 'scheme')?.props).toEqual({ fragments: false })
    expect(found.find(element => element.tag === 'step')?.props).toEqual({ n: '1', step: 2 })
    expect(found.find(element => element.tag === 'deck-image')?.props).toEqual({ src: 'data:image/png;base64,iVBORw0KGgo=', preview: true })
    expect(found.find(element => element.tag === 'a')?.props?.href).toBe('https://example.com')
    expect(found.find(element => element.tag === 'img')?.props?.src).toBe('/a.png')
  })
})

describe('a text that the compiler of MDC cannot read', () => {
  it('ends its parse with the error, after an asynchronous plugin such as the syntax highlighting', async () => {
    // An element without children, on which the compiler throws as on a text nested too deep.
    const broken = { instance: () => async () => ({ type: 'root', children: [{ type: 'element', tagName: 'a', properties: {} }] }) }
    await expect(parseSettled('a', { rehype: { plugins: { broken } } })).rejects.toThrow(TypeError)
  })
})

describe('a paragraph that the parser of MDC reads in a time that grows as the square of its closing brackets', () => {
  const timed = async (run: () => Promise<unknown>) => {
    const started = performance.now()
    await run()
    return performance.now() - started
  }

  it('is refused before the parse, on one line or on lines that follow each other', async () => {
    const oneLine = `# Titre\n\n${']'.repeat(128_000)}`
    const manyLines = `[${'a'.repeat(5000)}\n${']{}\n'.repeat(40_000)}`
    for (const text of [oneLine, manyLines])
      expect(await timed(() => expect(parseSettled(text)).rejects.toThrow(/closing brackets/))).toBeLessThan(1000)
  })

  it('is refused when a line of no-break spaces joins its halves', () => {
    const half = ']'.repeat(PARAGRAPH_BRACKET_LIMIT / 2 + 1)
    expect(slowParagraph(`${half}\n\u00A0\n${half}`)).toEqual({ line: 1 })
    expect(slowParagraph(`${half}\n \t\n${half}`)).toBeUndefined()
    expect(slowParagraph(`${half}\r\n\r\n${half}`)).toBeUndefined()
  })

  it('names the line the paragraph starts on', () => {
    expect(slowParagraph(`# Titre\n\nUn texte\n${']'.repeat(PARAGRAPH_BRACKET_LIMIT + 1)}\n\nFin`)).toEqual({ line: 3 })
  })

  it('is read at the limit, in a time a visitor does not notice', async () => {
    expect(slowParagraph(']'.repeat(PARAGRAPH_BRACKET_LIMIT))).toBeUndefined()
    expect(await timed(() => parseSettled(']'.repeat(PARAGRAPH_BRACKET_LIMIT)))).toBeLessThan(1000)
  })

  it('is refused when its brackets are written in a fence that the parser closes early', async () => {
    // A fence opened at four spaces is a line of indented code for the parser: the lines after it are a paragraph.
    const indented = `para\n\n    \`\`\`\n${' ]\n'.repeat(16_000)}    \`\`\`\n`
    // The parser reads no fence inside a block of HTML, which ends at the empty line.
    const html = `<div>\n\`\`\`\n\n${']'.repeat(16_000)}\n\`\`\`\n`
    for (const text of [indented, html])
      expect(await timed(() => expect(parseSettled(text)).rejects.toThrow(/closing brackets/))).toBeLessThan(1000)
  })

  it('counts the brackets of each run of lines apart, and those of fenced code with the others', async () => {
    const paragraphs = Array.from({ length: 20 }, () => ']'.repeat(PARAGRAPH_BRACKET_LIMIT)).join('\n\n')
    const data = (rows: number) => `\`\`\`json\n${'[1, 2],\n'.repeat(rows)}\`\`\``
    expect(slowParagraph(paragraphs)).toBeUndefined()
    expect(slowParagraph(data(PARAGRAPH_BRACKET_LIMIT))).toBeUndefined()
    expect(slowParagraph(data(PARAGRAPH_BRACKET_LIMIT + 1))).toEqual({ line: 1 })
    await expect(parseSettled(data(PARAGRAPH_BRACKET_LIMIT))).resolves.toBeDefined()
  })
})
