import type { MDCNode } from '@nuxtjs/mdc'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { attributeMentions, blockEndAround, bodyMedia, checkDeck, componentAttributeIssues, componentAttributeMentions, componentMentions, containerPrefix, directiveMentions, escapeBlockStart, escapeHeadingClose, headingTextRange, isSectionSlide, listItemTextStart, malformedAttributeMentions, opensBlock, problemCode, refusedMarkupMentions, registerDeckComponents, registerDeckExtension, resetDeckComponents, resetDeckExtensions, slideOpenings, slideRanges, slideSourceAt, slideTitle, splitSlides, unclosedBlocks, valueMentions } from '@vignettes/core/deck'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PARSERS } from '../../packages/nuxt/src/runtime/utils/slide-ast.ts'

function positions(raw: string, parser: 'heading' | 'separator') {
  return splitSlides(raw, parser).map(({ startLine, h, v }) => `${startLine}:${h}.${v}`)
}

describe('the text a deck writes around inline code and labels', () => {
  const names = (text: string) => directiveMentions(text).map(mention => mention.name)

  it('closes inline code at the next run of as many backticks, as Markdown does', () => {
    expect(names('`a``b` :read{c="d"} `e`')).toEqual(['read'])
    expect(names('`` ` :code `` :read')).toEqual(['read'])
    expect(names('``a` :read')).toEqual(['read'])
  })

  it('gives the attributes after a label to its directive, and those after a text that holds one to the text', () => {
    const tags = (text: string) => valueMentions(text).map(({ tag, value }) => [tag, value])
    expect(tags(':a[label]{b="c"}')).toEqual([['a', 'c']])
    expect(tags(':a[a \\[label]{b="c"}')).toEqual([['a', 'c']])
    expect(tags('[text :a[label] text]{b="c"}')).toEqual([['span', 'c']])
  })

  it('reads a brace inside a value, and stops the attributes of an open block at the next directive', () => {
    const attributes = (text: string) => componentAttributeMentions(text).map(({ tag, name, value }) => [tag, name, value])
    expect(attributes('::box{title=\'a { b\' items="c"}')).toEqual([['box', 'title', 'a { b'], ['box', 'items', 'c']])
    expect(attributes(':a{b="c" :d{e="f"}')).toEqual([['a', 'b', 'c'], ['d', 'e', 'f']])
  })

  it('reads the image of a link, and an escaped bracket in its text', () => {
    const images = (text: string) => valueMentions(text).filter(({ tag }) => tag === 'img').map(({ value }) => value)
    expect(images('[![a](b.png)](https://c.example)')).toEqual(['b.png'])
    expect(images('![a \\[b](c.png)')).toEqual(['c.png'])
  })
})

describe('splitSlides, heading decks', () => {
  it('keeps a thematic break inside the title slide', () => {
    expect(positions('# T\n\ntext\n\n---\n\nmore\n\n## A\n\nx', 'heading')).toEqual(['1:0.0', '9:1.0'])
  })

  it('opens a slide on a thematic break outside the title slide, spaced ones included', () => {
    expect(positions('## A\n\na\n\n* * *\n\nb\n\n___\n\nc', 'heading')).toEqual(['1:0.0', '5:1.0', '9:2.0'])
  })

  it('reads no fence in a line that opens with inline code between three backticks', () => {
    expect(splitSlides('## A\n\n```a``` text\n\n## B\n\n~~~a`b\n## C\n~~~\n', 'heading')).toHaveLength(2)
  })

  it.each([0, 2, 4, 8].flatMap(column => [0, 1, 3].map(fence => [column, fence])))('reads the fenced code of a block at column %i, %i spaces further, as MDC does', async (column, fence) => {
    const pad = (spaces: number, lines: string[]) => lines.map(line => ' '.repeat(spaces) + line)
    const raw = ['::::Outer', ...pad(column, [':::Inner', ...pad(fence, ['```md', '::Sample', ':::', '```']), '', '::Read', '::', ':::']), '::::'].join('\n')
    const components = (nodes: readonly MDCNode[]): string[] => nodes.flatMap(node => node.type === 'element' ? [...(/^(?:outer|inner|sample|read)$/.test(node.tag) ? [node.tag] : []), ...components(node.children)] : [])
    expect(directiveMentions(raw).map(mention => mention.name.toLowerCase())).toEqual(components((await parseMarkdown(raw)).body.children as MDCNode[]))
    expect(unclosedBlocks(raw)).toEqual([])
  })

  it('reads fenced code as content at every indent, in a list, a slot or a block', () => {
    const pad = (spaces: number, lines: string[]) => lines.map(line => line && ' '.repeat(spaces) + line)
    const missed: string[] = []
    for (const lead of [[], ['1. item', ''], ['- a', '  - b', ''], ['1. item'], ['text', ''], ['#left']]) {
      for (const block of [undefined, 0, 2, 4]) {
        for (const indent of [0, 2, 3, 4, 6, 8]) {
          for (const fence of ['```', '~~~']) {
            const code = [...lead, ...pad(indent, [`${fence}md`, '::Sample', '', '## Not a slide', fence])]
            const raw = ['## A', '', ...(block === undefined ? code : pad(block, [':::Outer', ...code, ':::'])), '', '## B', ''].join('\n')
            if (splitSlides(raw, 'heading').length !== 2 || unclosedBlocks(raw).length || directiveMentions(raw).some(mention => mention.name === 'Sample'))
              missed.push(raw)
          }
        }
      }
    }
    expect(missed).toEqual([])
  })

  it('closes the code of a list item on a fence less indented than its opening', () => {
    expect(splitSlides('## A\n\n1. a\n\n     ```md\n     ::Sample\n    ```\n\n## B\n', 'heading')).toHaveLength(2)
  })

  it('reads no fence in an indented line that no closing fence follows', () => {
    expect(splitSlides('## A\n\n- a\n\n\t```js\n\n## B\n\n\t```js\n\t```\n', 'heading')).toHaveLength(2)
    expect(splitSlides('## A\n\n    ```js\n\n## B\n\n```\n## Not a slide\n```\n', 'heading')).toHaveLength(2)
  })

  it('reads fenced code and MDC blocks as content', () => {
    expect(positions('## A\n\n```\n## not\n---\n```\n\n## B', 'heading')).toEqual(['1:0.0', '8:1.0'])
    expect(positions('::FullScreenImage{src="/bg.png"}\n# Title\n::\n\n## Next', 'heading')).toEqual(['1:0.0', '5:1.0'])
    expect(positions(':::Screens\n::StoryFrame{story="x"}\n::\n## inside\n:::\n\n## B', 'heading')).toEqual(['1:0.0', '7:1.0'])
  })

  it.each([
    ['an opening block', '::Quote{author="X'],
    ['an opening fence', '```js'],
    ['a heading and a break', '---\n\n## Caché'],
  ])('cuts no slide in a comment that holds %s, nor joins those that follow', (_, hidden) => {
    const raw = `## Un\n\n<!--\n${hidden}\n-->\n\n---\n\n## Deux\n`
    for (const parser of ['heading', 'separator'] as const)
      expect(splitSlides(raw, parser).map(slide => slide.text.trim())).toEqual([`## Un\n\n<!--\n${hidden}\n-->`, ...(parser === 'heading' ? ['---', '## Deux'] : ['## Deux'])])
  })

  it.each([
    ['of the same length', '::Fragments', '::Image{src="/x.png"}\n::', '::'],
    ['written as code', '::Fragments', '```md\n::\n```', '::'],
  ])('keeps a block open past the end of a block %s in its comment', (_, block, hidden, close) => {
    expect(splitSlides(`## Un\n\n${block}\n- a\n\n<!--\n${hidden}\n-->\n\n### Suite\n\n- b\n${close}\n\n## Deux\n`, 'heading')).toHaveLength(2)
  })

  it('cuts the slides that follow an unindented line under the comment of a list item', () => {
    expect(splitSlides('## Un\n\n- a\n\n  <!-- note\n\n---\n\nb\n\n---\n\nc\n  -->\n', 'separator')).toHaveLength(3)
  })

  it.each(['<!-- b -->', '```mermaid\nA --> B\n```'])('keeps the slides that follow a comment without its end, before %j', (text) => {
    expect(splitSlides(`## Un\n\n<!-- a\n\n## Deux\n\n${text}\n\n## Trois\n`, 'heading')).toHaveLength(3)
  })

  it('lifts the paragraph of a setext heading', () => {
    expect(positions('## A\n\ntext\n\nPara\n---\n\nafter', 'heading')).toEqual(['1:0.0', '5:1.0'])
    expect(positions('Para\n---\n\ntext', 'heading')).toEqual(['1:0.0'])
  })

  it('stacks a `###` unless it opens its section', () => {
    expect(positions('## A\n\n### v1\n\ntext\n\n### v2\n\n## B\n\n### only', 'heading'))
      .toEqual(['1:0.0', '3:0.1', '7:0.2', '9:1.0', '11:1.1'])
  })

  it('starts after the frontmatter and returns nothing for an empty deck', () => {
    expect(positions('---\ntitle: x\n---\n\n# T\n\n## A', 'heading')).toEqual(['5:0.0', '7:1.0'])
    expect(splitSlides('', 'heading')).toEqual([])
  })
})

describe('splitSlides, separator decks', () => {
  it('splits on `---` and stacks on `----`, outside fenced code', () => {
    expect(positions('a\n---\nb\n----\nc\n---\n```\n---\n```\nd', 'separator')).toEqual(['1:0.0', '3:1.0', '5:1.1', '7:2.0'])
  })

  it('keeps the separators out of the slides', () => {
    expect(splitSlides('a\n---\nb', 'separator').map(s => s.text)).toEqual(['a', 'b'])
  })
})

describe('parsed slides', () => {
  it('keeps a thematic break and the fenced code of the slide it opens', async () => {
    const [, slide] = await PARSERS.heading.parse('## A\n\ntext\n\n---\n\n```\na\n---\n```', {} as any)
    const children = (slide!.body as any).children
    expect(children.map((node: any) => node.tag)).toEqual(['hr', 'pre'])
    expect(children[1].props.code).toBe('a\n---\n')
  })

  it('resolves a link reference defined on another slide of a heading deck', async () => {
    const [slide] = await PARSERS.heading.parse('## A\n\n[x][ref]\n\n## B\n\n[ref]: https://e.x', {} as any)
    const link = (slide!.body as any).children[0].children[0]
    expect(link.tag).toBe('a')
    expect(link.props.href).toBe('https://e.x')
  })

  it('keeps fenced code whole in a separator deck', async () => {
    const slides = await PARSERS.separator.parse('a\n---\n```\nb\n---\nc\n```', {} as any)
    expect(slides).toHaveLength(2)
    expect((slides[1]!.body as any).children[0].props.code).toBe('b\n---\nc\n')
  })
})

describe('componentMentions', () => {
  it('places each mention by line and column, names compared without case and hyphens', () => {
    const raw = '# Title\n\n::callout\ntext\n::\n\nSee :Call-out{a="b"} here'
    expect(componentMentions(raw, ['Callout'])).toEqual([
      { name: 'callout', line: 3, column: 0, length: 9 },
      { name: 'Call-out', line: 7, column: 4, length: 9 },
    ])
  })

  it('leaves out the frontmatter, fenced code and inline code', () => {
    const raw = '---\ntitle: ":Callout"\n---\n\n```md\n::Callout\n```\n\nWrite `::Callout` to\n\n::Callout\n::'
    expect(componentMentions(raw, ['Callout']).map(mention => mention.line)).toEqual([11])
  })
})

describe('directiveMentions', () => {
  it('places every directive with its colons, outside the frontmatter and code, and after no letter', () => {
    const raw = '---\ntitle: ":pretitle"\n---\n\n::::Columns\n:pretitle{text="a"} `::Quote` été:subtitle{text="b"}\n```\n::Quote\n```'
    expect(directiveMentions(raw)).toEqual([
      { name: 'Columns', colons: '::::', line: 5, column: 0, length: 11 },
      { name: 'pretitle', colons: ':', line: 6, column: 0, length: 9, attributes: { from: 9, to: 19 } },
    ])
  })
})

describe('attributeMentions', () => {
  it('places each refused address and binding by line and column', () => {
    const raw = [
      '# Title',
      '::Iframe{src="javascript:alert(1)" title="t"}',
      '[a](javascript:alert(2)) ![b](/b.png) [c]{:href="storybook"}',
      ':layout{name="media-right" :src=\'"data:text/html,x"\'}',
      '::Image{src="data:image/png;base64,AA" :preview="true"}',
      '::Iframe{:src=\'"javascript:alert(\\\'x\\\')"\'}',
    ].join('\n')
    const found = attributeMentions(raw).map(({ line, column, length, reason }) => [line, raw.split('\n')[line - 1]!.slice(column, column + length), reason])
    expect(found).toEqual([
      [2, 'src="javascript:alert(1)"', 'url'],
      [3, ':href="storybook"', 'binding'],
      [3, 'javascript:alert(2)', 'url'],
      [4, ':src=\'"data:text/html,x"\'', 'url'],
      [6, ':src=\'"javascript:alert(\\\'x\\\')"\'', 'url'],
    ])
  })

  it('places an http address the page does not load, and leaves an http link', () => {
    const raw = '::Iframe{src="http://example.com" title="t"}\n![a](http://example.com/a.png) [b](http://example.com)\n::Iframe{src="http://localhost:6006"}'
    const found = attributeMentions(raw).map(({ line, reason }) => [line, reason])
    expect(found).toEqual([[1, 'http'], [2, 'http']])
  })

  it('places an attribute that no slide keeps, with a value or written alone', () => {
    const raw = '[a]{popover} [b]{contentEditable="true" title}\n::Image{src="/a.png" autofocus}\n{{ command }} {popover} [c]{.popover}'
    const found = attributeMentions(raw).map(({ line, column, length, reason }) => [line, raw.split('\n')[line - 1]!.slice(column, column + length), reason])
    expect(found).toEqual([[1, 'popover', 'attribute'], [1, 'contentEditable="true"', 'attribute'], [2, 'autofocus', 'attribute']])
  })

  it('leaves out the frontmatter and fenced code', () => {
    const raw = '---\nstorybook: javascript:x\n---\n\n```md\n::Iframe{src="javascript:x"}\n```\n'
    expect(attributeMentions(raw)).toEqual([])
  })
  it('reads a destination between angle brackets to its closing bracket, spaces included', () => {
    const raw = '[x](<javascript:a b>) ![y](</images/a b.png>)'
    const found = attributeMentions(raw).map(({ column, length, reason }) => [raw.slice(column, column + length), reason])
    expect(found).toEqual([['javascript:a b', 'url']])
  })
})

describe('refusedMarkupMentions', () => {
  it('places the refused elements, as HTML or as a directive, and the refused attributes of an HTML element', () => {
    const raw = [
      '<button popovertarget="a">Go</button> <div id="a" popover>text</div>',
      ':input{type="password"} ::notes',
      '::Dialog',
      '<DIV title="a popover" accesskey="s"> <textarea>',
    ].join('\n')
    const found = refusedMarkupMentions(raw).map(({ name, line, column, length, reason }) => [name, line, raw.split('\n')[line - 1]!.slice(column, column + length), reason])
    expect(found).toEqual([
      ['button', 1, '<button popovertarget="a">', 'element'],
      ['popover', 1, 'popover', 'attribute'],
      ['input', 2, ':input', 'element'],
      ['dialog', 3, '::Dialog', 'element'],
      ['accesskey', 4, 'accesskey="s"', 'attribute'],
      ['textarea', 4, '<textarea>', 'element'],
    ])
  })

  it('leaves out code, an escaped tag, a value between braces, a task list and a comparison', () => {
    const raw = '`<button>` \\<button> [a]{title="<button> :input"}\n- [ ] a\n- [x] b\n1 <select et 2\n```html\n<form>\n```\n<details><summary>s</summary></details>'
    expect(refusedMarkupMentions(raw)).toEqual([])
  })

  it('warns without blocking a publication, outside a comment', () => {
    const problems = checkDeck('---\ntitle: t\n---\n\n<!-- <button> -->\n\n<button>Go</button> [a]{popover}\n').map(problem => [problem.line, problemCode(problem), problem.severity])
    expect(problems).toEqual([[7, 'refused', 'warning'], [7, 'refused', 'warning']])
  })
})

describe('componentAttributeIssues', () => {
  const issues = (raw: string) => componentAttributeIssues(raw).map(({ kind, component, line, column, length }) => [kind, component, line, raw.split('\n')[line - 1]!.slice(column, column + length)])

  it('places an unknown attribute and "false" written as a text', () => {
    const raw = [
      '# Title',
      '::Fragments{dim="false" efect="grow" collapse .big class="x" data-id="a"}',
      '::Fragments{:dim="false" effect="fade-up"}',
      ':::Columns{size="lg"}',
      '::Foo{bar="1"}',
      ':layout{zz="1"}',
    ].join('\n')
    expect(issues(raw)).toEqual([
      ['false-text', 'Fragments', 2, 'dim="false"'],
      ['unknown', 'Fragments', 2, 'efect="grow"'],
    ])
  })

  describe('with the components of the explanation kit', () => {
    beforeEach(() => registerDeckComponents(SCHEMA_COMPONENTS))
    afterEach(() => resetDeckComponents())

    it('places an attribute written alone or empty on the attribute', () => {
      expect(issues('::Column{ratio span="2"}\n::\n\n:::Fragments{effect="" dim}\n:::\n::Node{id="" title="A"}\n::')).toEqual([
        ['no-value', 'Column', 1, 'ratio'],
        ['no-value', 'Fragments', 4, 'effect=""'],
        ['no-value', 'Node', 6, 'id=""'],
      ])
    })

    it('places a missing attribute on the component, and an empty one on itself', () => {
      expect(issues('::State{label="Brouillon"}\n::\n::Edge{from="" to="b"}\n::\nVoir :i{} ici.')).toEqual([
        ['missing', 'State', 1, '::State'],
        ['no-value', 'Edge', 3, 'from=""'],
        ['missing', 'IconInline', 5, ':i'],
      ])
    })

    it('finds nothing in written attributes, a `true` the attribute takes, and a block MDC cannot read', () => {
      expect(issues('::Node{id="a" title="A"}\n::\n::Image{src="/a.png" preview}\n::\n::Node{title="X}\n::')).toEqual([])
    })
  })
})

describe('splitSlides, a setext underline after another block', () => {
  it('keeps a thematic break under an html block tag', () => {
    expect(positions('## A\n\n<div>Block</div>\n---\n\n## B', 'heading')).toEqual(['1:0.0', '4:1.0', '6:2.0'])
  })

  it('lifts a line in italics into a setext heading', () => {
    expect(positions('# T\n\n*A line*\n---\n\nx', 'heading')).toEqual(['1:0.0', '3:1.0'])
  })
})

describe('isSectionSlide', () => {
  const sections = (raw: string, parser: 'heading' | 'separator') =>
    splitSlides(raw, parser).map(slide => isSectionSlide(slide.text))

  it.each([
    ['a heading alone', '## Part one'],
    ['a heading and one line', '## Part one\n\nWhat this part covers.'],
    ['a heading and one paragraph on two lines', '## Part one\n\nWhat this part\ncovers.'],
    ['a line in italics', '## Part one\n\n*A line in italics.*'],
    ['a line in bold', '## Part one\n\n**A line in bold.**'],
    ['a line that opens with an inline component', '## Part one\n\n:i{name="ri:heart-line"} Merci'],
    ['a line that opens with a number', '## Part one\n\n2026, the year in review'],
    ['a line that opens with an inline tag', '## Part one\n\n<abbr title="Interface">API</abbr> en bref'],
    ['an html comment', '## Part one\n\n<!-- to rewrite -->\n\nOne line.'],
    ['speaker notes and annotations', '## Part one\n\n:pretitle{text="Chapter"}\n\n::Notes\nWhat to say.\n\nMore to say.\n::'],
    ['a setext heading', 'Part one\n--------\n\nOne line.'],
    ['a short line whose link target is long', `## Part one\n\n[Read the guide of the procedure.](https://example.com/${'a'.repeat(120)})`],
  ])('reads %s as a section', (_, text) => {
    expect(isSectionSlide(text)).toBe(true)
  })

  it.each([
    ['two paragraphs', '## Part one\n\nThe first line.\n\nThe second line.'],
    ['a paragraph longer than 140 characters', `## Part one\n\n${'word '.repeat(30)}`],
    ['a list', '## Part one\n\n- One point'],
    ['a numbered list', '## Part one\n\n1. One point'],
    ['a quote', '## Part one\n\n> A quote'],
    ['an image alone', '## Part one\n\n![A photo](/a.png)'],
    ['a component alone', '## Part one\n\n:StoryFrame{story="a--b"}'],
    ['a block component', '## Part one\n\n::Highlight\nKey message.\n::'],
    ['a layout', '## Part one\n\n:layout{name="media-right" src="/a.png"}'],
    ['a ### heading', '### Alone'],
    ['a # heading', '# Title'],
  ])('reads %s as a content slide', (_, text) => {
    expect(isSectionSlide(text)).toBe(false)
  })

  it('reads the displayed text of a long paragraph', () => {
    expect(isSectionSlide(`## Part one\n\n[${'word '.repeat(30)}](/a)`)).toBe(false)
  })

  it('applies to the slides of both parsers', () => {
    const body = '## Part one\n\nOne line.\n\n### A point\n\nSome text.'
    expect(sections(`# Title\n\n${body}`, 'heading')).toEqual([false, true, false])
    expect(sections(`# Title\n\n---\n\n## Part one\n\nOne line.\n\n---\n\n## A list\n\n- One point`, 'separator')).toEqual([false, true, false])
  })
})

describe('unclosedBlocks', () => {
  it('lists the blocks no closing line ends, outside fenced code', () => {
    const raw = '---\ntitle: T\n---\n### Citation\n\n::Quote{author="A"}\nTexte.\n\n---\n\n### Suite\n\n```md\n::Columns\n```\n'
    expect(unclosedBlocks(raw)).toEqual([{ name: 'Quote', colons: '::', line: 6, column: 0, length: 7 }])
  })

  it('lists none when each block is closed, nested blocks included', () => {
    expect(unclosedBlocks(':::Columns\n::Column\nA\n::\n::Column\nB\n::\n:::\n')).toEqual([])
  })
})

describe('blockEndAround', () => {
  const raw = '### Citation\n\n::Quote{author="A"}\nTexte.\n::\n\n### Colonnes\n\n:::Columns\n::Column\nA\n::\n:::\n'

  it('gives the line that closes the outermost block around the caret', () => {
    expect(blockEndAround(raw, 3)).toBe(5)
    expect(blockEndAround(raw, 11)).toBe(13)
  })

  it('gives nothing outside a block, nor in a block left open', () => {
    expect(blockEndAround(raw, 1)).toBeUndefined()
    expect(blockEndAround('::Notes\nA\nB', 2)).toBeUndefined()
  })
})

describe('malformedAttributeMentions', () => {
  it('marks a missing brace, a missing quote and a value between typographic quotes', () => {
    const raw = ':subtitle{text="Sous-titre"\n\n::Quote{author="Jean}\n::\n\n::Quote{author=«Une usagère»}\n::\n'
    expect(malformedAttributeMentions(raw).map(({ name, reason, line }) => [name, reason, line])).toEqual([
      ['subtitle', 'brace', 1],
      ['Quote', 'quote', 3],
      ['Quote', 'typographic', 6],
    ])
  })

  it.each([
    ['inner-quote', 'author="Bob "x""'],
    ['inner-quote', 'author="dit " oui""'],
    ['inner-quote', 'author=\'l\'été\''],
    ['inner-quote', 'author=\'l\' été\' role="b"'],
    ['inner-quote', 'author=l\'été'],
    ['inner-quote', 'author="Bob \\"x\\""'],
    ['quote', 'author=\'l été'],
    ['inner-quote', ':author="\\"a\\""'],
    ['space', 'author="a"role="b"'],
    ['space', 'author="a".large'],
  ])('marks as %s the attributes {%s}, which MDC shows as text', async (reason, attributes) => {
    const raw = `::Quote{${attributes}}\nTexte\n::\n`
    expect(malformedAttributeMentions(raw)).toEqual([expect.objectContaining({ name: 'Quote', reason, line: 1, column: 0 })])
    expect(componentAttributeIssues(raw)).toEqual([])
    expect(JSON.stringify((await parseMarkdown(raw)).body)).not.toContain('"tag":"quote"')
  })

  it.each([
    ['author=\'Écran 27"\'', 'Écran 27"'],
    ['author=\'Le « dossier » "unique"\'', 'Le « dossier » "unique"'],
    ['author="l\'été"', 'l\'été'],
    ['author="l\'écran &quot;27&quot;"', 'l\'écran "27"'],
    ['author="C:\\"', 'C:\\'],
    ['author="C:\\" role="«x»"', 'C:\\'],
  ])('leaves the attributes {%s}, which MDC reads', async (attributes, author) => {
    const raw = `::Quote{${attributes}}\nTexte\n::\n`
    expect(malformedAttributeMentions(raw)).toEqual([])
    expect((await parseMarkdown(raw)).body.children[0]).toMatchObject({ tag: 'quote', props: { author } })
  })

  it('marks a value cut by a quote after the label of a component', () => {
    expect(malformedAttributeMentions('::Quote[Nom]{author="Bob "x""}\n::')).toEqual([{ name: 'Quote', reason: 'inner-quote', line: 1, column: 0, length: 30 }])
  })

  it.each([
    ['Texte :quote[Nom]{a="x"\nb="y"} fin', { a: 'x', b: 'y' }],
    ['- Texte :quote[Nom]{a="x"\n  b="y"} fin', { a: 'x', b: 'y' }],
    ['Texte :quote[Nom]{a="x} b\ny"} fin', { a: 'x} b\ny' }],
    [':quote[Nom]{a="Un.\n\nDeux."}', { a: 'Un.\n\nDeux.' }],
    ['- :quote[Nom]{a="Un"\n\n  b="Deux"}', { a: 'Un', b: 'Deux' }],
    ['Texte :quote{a=\'}\n="" =\'} fin', { a: '}\n="" =' }],
    ['Texte :quote[Nom]{a="\n`npm run dev`\n"} fin', { a: '\n`npm run dev`\n' }],
  ])('leaves %j, whose attributes go on after the line', async (raw, props) => {
    expect(malformedAttributeMentions(raw)).toEqual([])
    expect(JSON.stringify((await parseMarkdown(raw)).body)).toContain(`"tag":"quote","props":${JSON.stringify(props)}`)
  })

  it('marks a quote that cuts a value of attributes that go on after the line', async () => {
    const raw = 'Texte :quote[Nom]{a="Bob "x""\nb="y"} fin'
    expect(malformedAttributeMentions(raw)).toEqual([expect.objectContaining({ reason: 'inner-quote', line: 1 })])
    expect(JSON.stringify((await parseMarkdown(raw)).body)).toContain('"tag":"quote","props":{}')
  })

  it('leaves a binding after the label of a component', () => {
    expect(malformedAttributeMentions('Texte :quote[Nom]{{ $doc.author || "}" }} fin')).toEqual([])
    expect(malformedAttributeMentions('Texte :quote[Nom]{{ $doc.author" }} fin')).toEqual([])
  })

  it('marks a missing brace after the label of a block', async () => {
    const raw = '::Quote[Nom]{a="x"\nb="y"}\nTexte\n::'
    expect(malformedAttributeMentions(raw)).toEqual([expect.objectContaining({ reason: 'brace', line: 1 })])
    expect(JSON.stringify((await parseMarkdown(raw)).body)).not.toContain('"tag":"quote"')
  })

  it('leaves the quotes escaped in the JSON of a bound attribute', () => {
    expect(malformedAttributeMentions('::Chart{:data="[\\"a\\"]"}\n::')).toEqual([])
  })

  it('leaves well-written attributes, flags, unquoted values and quoted braces or typographic quotes', () => {
    const raw = ':::Screens{cols=3 lightbox}\n::StoryFrame{story="a--b" lightbox}\n::\n:::\n:i{name="ri:home-line"}\n:pretitle{text="Le « dossier » unique"}\n:quicklink{text="a}b" href="https://example.com"}'
    expect(malformedAttributeMentions(raw)).toEqual([])
  })
})

describe('bodyMedia', () => {
  afterEach(() => resetDeckExtensions())

  const slide = (...lines: string[]) => ['## Une diapositive', '', 'Un texte.', '', ...lines].join('\n')

  it('reads a markdown image and an image block alone in the body, with their lines', () => {
    expect(bodyMedia(slide('![Une vue](/images/a.png)'))).toEqual([
      { component: 'image', attributes: { src: '/images/a.png', alt: 'Une vue' }, from: 5, to: 5, movable: true },
    ])
    expect(bodyMedia(slide('::Image{src="/a.png" alt="Une vue"}', '::'))).toEqual([
      { component: 'Image', attributes: { src: '/a.png', alt: 'Une vue' }, from: 5, to: 6, movable: true },
    ])
  })

  it('leaves a media written inside another component, a list, a paragraph or the code', () => {
    expect(bodyMedia(slide('::Columns', ':::Column', '![x](/b.png)', ':::', '::'))).toEqual([])
    expect(bodyMedia(slide('```md', '![x](/b.png)', '```'))).toEqual([])
    expect(bodyMedia(slide('- Un point', '  ![x](/b.png)'))).toEqual([])
    expect(bodyMedia(['## Une diapositive', '', 'Un texte.', '![x](/b.png)'].join('\n'))).toEqual([])
    expect(bodyMedia(slide('    ![x](/b.png)'))).toEqual([])
    expect(bodyMedia(slide('![x](/b.png)', 'La suite du texte.'))).toEqual([])
    expect(bodyMedia(['## Une diapositive', '', 'Un texte.', ':Image{src="/a.png"}'].join('\n'))).toEqual([])
  })

  it('reads an image right under the heading or after the end of a block', () => {
    expect(bodyMedia('## Une diapositive\n![x](/b.png)\n').map(media => media.from)).toEqual([2])
    expect(bodyMedia(slide('::Notes', 'Une note.', '::', '![x](/b.png)')).map(media => media.from)).toEqual([8])
  })

  it('keeps in place a media that :layout cannot show as its component does', () => {
    const movable = (text: string) => bodyMedia(text).map(media => media.movable)
    expect(movable(slide('![x](/b.png "Un titre")'))).toEqual([false])
    expect(movable(slide('::Image{src="/a.png"}', 'Une légende', '::'))).toEqual([false])
    expect(movable(slide('::Image{src="/a.png" rounded}', '::'))).toEqual([false])
    expect(movable(slide('::Image{src="/a.png" fit="fill"}', '::'))).toEqual([false])
    expect(movable(slide('::Image[Une légende]{src="/a.png"}', '::'))).toEqual([false])
    expect(movable(slide('![x](/a.png){.rounded}'))).toEqual([false])
    expect(movable(slide('![x](/a.png)', '', '![y](/b.png)'))).toEqual([false, false])
    expect(movable(slide('![x](/a.png){.rounded}', '', '![y](/b.png)'))).toEqual([false, false])
  })

  it('counts a story as a media once the extension is registered', () => {
    registerDeckExtension(STORYBOOK_EXTENSION)
    expect(bodyMedia(slide('::StoryFrame{story="page--home" lightbox}', '::'))).toEqual([
      { component: 'StoryFrame', attributes: { story: 'page--home', lightbox: true }, from: 5, to: 6, movable: true },
    ])
    expect(bodyMedia(slide('::StoryFrame{story="page--home" label="Accueil"}', '::')).map(media => media.movable)).toEqual([false])
    expect(bodyMedia(slide('![x](/a.png)', '', '::StoryFrame{story="page--home"}', '::')).map(media => media.movable)).toEqual([false, false])
  })
})

describe('slideOpenings', () => {
  const lines = (raw: string) => slideOpenings(raw, 'separator').map(({ startLine, separatorLine }) => [separatorLine, startLine])

  it('adds, at its separator, each slide that a separator opens and that the deck does not show yet', () => {
    expect(lines('A\n\n---\n')).toEqual([[undefined, 1], [3, 3]])
    expect(lines('A\n\n---\n\n---\n\nB\n\n----\n\n----\n\nC\n\n---')).toEqual([[undefined, 1], [3, 3], [5, 6], [9, 9], [11, 12], [15, 15]])
    // The only filled part of a stack keeps the separator above it in its text.
    expect(lines('---\ntitle: T\n---\n\n----\n\nA')).toEqual([[undefined, 4], [5, 5]])
  })

  it('gives the slides of a deck as slideRanges does when none is empty, or when its headings cut it', () => {
    for (const [raw, parser] of [['A\n\n---\n\n::Chart\n---\ntype: bar\n---\n::\n\n```\n---\n```', 'separator'], ['', 'separator'], ['## A\n\n---\n\n---\n', 'heading']] as const)
      expect(slideOpenings(raw, parser)).toEqual(slideRanges(raw, parser))
  })
})

describe('slideSourceAt', () => {
  it('places the text of a slide in its deck', () => {
    const raw = '---\ntitle: T\n---\n\n## A\n\na\n\n## B\n\n### C\n\nc\n'
    for (const [h, v] of [[0, 0], [1, 0], [1, 1]]) {
      const slide = slideSourceAt(raw, 'heading', h!, v!)!
      expect(raw.slice(slide.from, slide.from + slide.text.length)).toBe(slide.text)
    }
    expect(slideSourceAt(raw, 'heading', 1, 1)!.text.startsWith('### C')).toBe(true)
    expect(slideSourceAt(raw, 'heading', 2, 0)).toBeUndefined()
  })

  it('places the slides of a separator deck after their separator line', () => {
    const raw = 'A\n\n---\n\nB\n\n----\n\nC'
    expect(slideSourceAt(raw, 'separator', 1, 1)).toEqual({ from: raw.indexOf('\n\nC') + 1, text: '\nC' })
  })
})

describe('opensBlock and escapeBlockStart', () => {
  const OPENING = ['## x', '# x', '---', '===', '***', '- x', '+ x', '* x', '1. x', '2) x', '> x', '| a |', '--|--', '| :-- | --: |', '-:', ':-:', ':--', '```', '~~~ js', '::Nom', ':::Nom{a="b"}', '::', ':Nom', ':icon{name="x"}', ':Nom[x]', '<!-- x', '<div>', '<style>p{}', '<script', '<center>x', '</summary>', '<?x', '<!DOCTYPE', '<![CDATA[', '<span>', '[a]: /b', '[^1]: note']

  it('knows the lines that open a block', () => {
    for (const line of OPENING)
      expect(opensBlock(line), line).toBe(true)
    for (const line of ['texte', 'Bilan : fin', '2026 en bref', '<kbd>Ctrl</kbd> + C', '<https://exemple.fr>', '**gras**', ':icon{name="x"} texte', '    ## indenté', '-x', '#x', '[lien](/a)', 'a | b', '[^1] renvoi'])
      expect(opensBlock(line), line).toBe(false)
  })

  it('escapes each of them into a line of text', () => {
    for (const line of OPENING) {
      const escaped = escapeBlockStart(line)
      expect(escaped, line).not.toBe(line)
      expect(opensBlock(escaped), escaped).toBe(false)
    }
    expect(escapeBlockStart('1. x')).toBe('1\\. x')
    expect(escapeBlockStart('::Nom')).toBe('\\:\\:Nom')
    expect(escapeBlockStart('  - x')).toBe('  \\- x')
    expect(escapeBlockStart('- Objectif : livrer')).toBe('\\- Objectif : livrer')
    expect(escapeBlockStart('- Étape 2. Livrer')).toBe('\\- Étape 2. Livrer')
  })

  it('escapes each of them into text MDC keeps in the paragraph', async () => {
    for (const line of OPENING) {
      const escaped = escapeBlockStart(line)
      for (const raw of [escaped, `début\n${escaped}`, `a | b\n${escaped}`]) {
        const [slide] = await PARSERS.separator.parse(raw, {} as never)
        expect(slide!.body.children.map((node: any) => node.tag), raw).toEqual(['p'])
      }
    }
  })

  it('leaves a line that opens nothing as it is', () => {
    expect(escapeBlockStart('texte')).toBe('texte')
  })
})

describe('the text of a heading and of a list item', () => {
  const text = (source: string) => {
    const range = headingTextRange(source)
    return range && { text: source.slice(range.from, range.to).trim(), underlined: range.underlined }
  }

  it('reads a heading without its marks, its closing marks and its underline', () => {
    expect(text('## Un **titre**')).toEqual({ text: 'Un **titre**', underlined: false })
    expect(text('### Un titre ###  ')).toEqual({ text: 'Un titre', underlined: false })
    expect(text('## Langage C\\#')).toEqual({ text: 'Langage C\\#', underlined: false })
    expect(text('Un titre\nsur deux lignes\n===')).toEqual({ text: 'Un titre\nsur deux lignes', underlined: true })
    expect(text('## #')).toEqual({ text: '', underlined: false })
  })

  it('escapes the marks that would close a heading', async () => {
    expect(escapeHeadingClose('Langage C #')).toBe('Langage C \\#')
    expect(escapeHeadingClose('#')).toBe('\\#')
    expect(escapeHeadingClose('C#')).toBe('C#')
    expect(text(`## ${escapeHeadingClose('Langage C #')}`)!.text).toBe('Langage C \\#')
    const [slide] = await PARSERS.separator.parse(`## ${escapeHeadingClose('Langage C #')}`, {} as never)
    expect(slide!.header!.children[0].children[0].value).toBe('Langage C #')
  })

  it('starts the text of a list item after its marker and the box of a task', () => {
    for (const [source, start] of [['- un', 1], ['  1. deux', 4], ['- [ ] tâche', 5], ['* [X] faite', 5], ['-', 1]] as const)
      expect(listItemTextStart(source), source).toBe(start)
  })

  it('reads the quote marks and the indentation that start a line', () => {
    expect(containerPrefix('> et continue')).toBe('> ')
    expect(containerPrefix('  > > suite')).toBe('  > > ')
    expect(containerPrefix('  dure')).toBe('  ')
    expect(containerPrefix('texte')).toBe('')
  })
})

describe('slideTitle', () => {
  it('reads the first heading of a slide, at any level or underlined, as a reader sees it', () => {
    expect(slideTitle('## Un **titre** ##\n\nTexte')).toMatchObject({ text: 'Un titre', underlined: false })
    expect(slideTitle('Texte\n\n###### Petit [titre](/a)')!.text).toBe('Petit titre')
    expect(slideTitle('---\n\nTitre sur\ndeux lignes\n---\n\nTexte')).toMatchObject({ text: 'Titre sur deux lignes', underlined: true })
    expect(slideTitle('## Langage C \\#')!.text).toBe('Langage C #')
  })

  it('places the source of the title in the slide text', () => {
    const text = '---\n\n## Un **titre**\n'
    const title = slideTitle(text)!
    expect(text.slice(title.from, title.to)).toBe('Un **titre**')
  })

  it('gives no title to a slide without one, or with an empty first heading', () => {
    expect(slideTitle('```\n## code\n```\n\nTexte')).toBeUndefined()
    expect(slideTitle('::Notes\n## notes\n::')).toBeUndefined()
    expect(slideTitle('##\n\n## Ensuite')).toBeUndefined()
  })
})
