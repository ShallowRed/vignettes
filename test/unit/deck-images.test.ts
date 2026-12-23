import type { DeckComponent, ImageSource } from '@vignettes/core/deck'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  BUILT_IN_COMPONENTS,
  classifyImageSource,
  DECK_ANNOTATIONS,
  deckImageSources,
  leftImagePaths,
  LEGACY_COMPONENTS,
  parserIdFor,
  registerDeckComponents,
  registerDeckExtension,
  resetDeckExtensions,
  splitFrontmatter,
  unreadImagePaths,
  uploadedImageSlides,
  withImageSources,
  withPulledImages,
} from '@vignettes/core/deck'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { referencedImages } from '../../layers/studio/shared/storage/media-refs'
import { referencedDeckAssets } from '../../packages/freeze/src/assets.ts'
import { PARSERS } from '../../packages/nuxt/src/runtime/utils/slide-ast.ts'
import { loadedImages } from './helpers/loaded-images.ts'

// The components the command line registers (packages/cli/src/components.ts).
beforeAll(() => {
  registerDeckExtension(STORYBOOK_EXTENSION)
  registerDeckComponents(SCHEMA_COMPONENTS)
})
afterAll(() => resetDeckExtensions())

const UPLOADED = '/media/0123456789abcdef0123456789abcdef.png'

/** Each source as `[value, kind, written text at its place]`. */
function read(raw: string) {
  const lines = raw.split('\n')
  return deckImageSources(raw).map(source => [source.value, source.source.kind, lines[source.line - 1]!.slice(source.column, source.column + source.length)])
}

/** The local paths of a deck, each one under a name made from it. */
function namesOf(raw: string): Map<string, string> {
  const names = new Map<string, string>()
  for (const { source } of deckImageSources(raw)) {
    if (source.kind === 'local')
      names.set(source.path, `${String(names.size).padStart(32, '0')}.png`)
  }
  return names
}

describe('the class of an image address (classifyImageSource)', () => {
  it.each([
    ['./a.png', { kind: 'local', path: './a.png', suffix: '' }],
    ['images/a.png', { kind: 'local', path: 'images/a.png', suffix: '' }],
    ['..x.png', { kind: 'local', path: '..x.png', suffix: '' }],
    ['./a%20b.png', { kind: 'local', path: './a b.png', suffix: '' }],
    ['./a.png?v=2', { kind: 'local', path: './a.png', suffix: '?v=2' }],
    ['./icons.svg#star', { kind: 'local', path: './icons.svg', suffix: '#star' }],
    ['  ./a.png ', { kind: 'local', path: './a.png', suffix: '' }],
    ['./a\n.png', { kind: 'local', path: './a.png', suffix: '' }],
    [UPLOADED, { kind: 'uploaded' }],
    ['/images/a.png', { kind: 'site' }],
    ['/themes/ministere/assets/operateur.svg', { kind: 'site' }],
    ['/frozen/deck/a.png', { kind: 'site' }],
    ['/favicon.svg', { kind: 'site' }],
    ['https://example.org/a.png', { kind: 'remote' }],
    ['HTTP://example.org/a.png', { kind: 'remote' }],
    ['data:image/png;base64,AA', { kind: 'data' }],
    ['data:image/x-icon;base64,AA', { kind: 'other' }],
    ['#x', { kind: 'other' }],
    ['?v=1', { kind: 'other' }],
    ['', { kind: 'other' }],
    ['/media/a.png', { kind: 'other' }],
    ['/autre/a.png', { kind: 'other' }],
    ['//example.org/a.png', { kind: 'other' }],
    ['.\\a.png', { kind: 'other' }],
    ['./a%zz.png', { kind: 'other' }],
    ['javascript:alert(1)', { kind: 'other' }],
    ['c:a.png', { kind: 'other' }],
  ])('reads %j', (value, expected) => {
    expect(classifyImageSource(value)).toEqual(expected)
  })
})

describe('the image sources of a deck (deckImageSources)', () => {
  it('reads the markdown images, a destination between angle brackets at its place', () => {
    expect(read('![x](<./a b.png>) ![y](./c.png?v=2) ![z](https://e.org/z.png) [d](./d.png)')).toEqual([
      ['./a b.png', 'local', './a b.png'],
      ['./c.png?v=2', 'local', './c.png?v=2'],
      ['https://e.org/z.png', 'remote', 'https://e.org/z.png'],
    ])
  })

  it('reads the media of :layout and of the earlier forms that is an image', () => {
    const raw = [
      ':layout{media="right" src="./l.png"}',
      ':layout{src="./page.html"}',
      ':layout{src="./typed" type="image"}',
      ':layout{story="x" src="./story.png"}',
      '::FullScreenImage{src="./f.png"}',
      '::',
      '::SplitSlide{src="./s.png" type="image"}',
      '::',
      '::SplitSlide{src="./frame.png"}',
      '::',
    ].join('\n')
    expect(read(raw)).toEqual([
      ['./l.png', 'local', './l.png'],
      ['./typed', 'local', './typed'],
      ['./f.png', 'local', './f.png'],
      ['./s.png', 'local', './s.png'],
    ])
  })

  it('reads the last src of a block, the one the renderer shows', () => {
    const raw = ':layout{src="./x.png" src="./y.png"}\n\n::StoryFrame{src="./a.png" type="image" src="./b.png"}\n::'
    expect(read(raw)).toEqual([
      ['./y.png', 'local', './y.png'],
      ['./b.png', 'local', './b.png'],
    ])
  })

  it('reads the src of a StoryFrame that is an image, alone or in a Screens', () => {
    const raw = [
      '::StoryFrame{src="./a.png" type="image"}',
      '::',
      '::StoryFrame{story="x" src="./b.png" type="image"}',
      '::',
      '::StoryFrame{story="x" src="./repli.png"}',
      '::',
      '::Screens',
      '::StoryFrame{src="./c.png" type="image"}',
      '::',
      '::',
    ].join('\n')
    expect(read(raw)).toEqual([
      ['./a.png', 'local', './a.png'],
      ['./b.png', 'local', './b.png'],
      ['./c.png', 'local', './c.png'],
    ])
    expect(withImageSources(raw, namesOf(raw)).text).toContain(`::StoryFrame{src="/media/${namesOf(raw).get('./c.png')}" type="image"}`)
  })

  it('reads the image values of the front matter placed between their quotes', () => {
    const raw = '---\ntitle: T\nbrand:\n  operator: ./o.svg\n  operatorAlt: ./Logo\nbackgrounds:\n  h1: \'./h1.png\'\n  h2: "./h2.png" # a comment\n  default: /images/d.png\n---\n\n# A\n'
    expect(deckImageSources(raw).map(({ value, key, placed }) => [value, key, placed])).toEqual([
      ['./o.svg', ['brand', 'operator'], true],
      ['./h1.png', ['backgrounds', 'h1'], true],
      ['./h2.png', ['backgrounds', 'h2'], true],
      ['/images/d.png', ['backgrounds', 'default'], true],
    ])
    expect(read(raw).map(([value, , written]) => written === value)).toEqual([true, true, true, true])
  })

  it('leaves without a place a value of the front matter written in another form', () => {
    for (const frontmatter of ['brand: { operator: ./x.svg }', 'brand:\n  operator: ./x\n    y.svg', 'brand:\n  operator: "./a\\u0020b.png"', 'brand:\n  operator: &logo ./x.svg']) {
      const [source] = deckImageSources(`---\ntitle: T\n${frontmatter}\n---\n\n# A\n`)
      expect([frontmatter, source?.source.kind, source?.placed]).toEqual([frontmatter, 'local', false])
    }
  })
})

type ImageClass = 'image' | 'image by type' | 'page'

// Each attribute of the registry that takes the address of an image or that
// `:layout` reads as its `src`, with the deck that writes ./a.png in it.
const IMAGE_ATTRIBUTES: Record<string, [ImageClass, string]> = {
  'slide-background.image': ['image', ':slide-background{image="./a.png"}'],
  'Quote.avatar': ['image', '::Quote{author="A" avatar="./a.png"}\nTexte\n::'],
  'Image.src': ['image', '::Image{src="./a.png"}\n::'],
  'Iframe.src': ['page', '::Iframe{src="./a.png"}\n::'],
  'JsonTour.image': ['image', '::JsonTour{image="./a.png"}\n::'],
  'StoryFrame.src': ['image by type', '::StoryFrame{src="./a.png" type="image"}\n::'],
  'FullScreenImage.src': ['image', '::FullScreenImage{src="./a.png"}\n::'],
  'SplitSlide.src': ['image by type', '::SplitSlide{src="./a.png" type="image"}\n::'],
}

describe('the images of a deck written in HTML (deckImageSources)', () => {
  it('reads the first src of each img between quotes, names read without case', () => {
    const raw = [
      '<img src="./a.png"> <IMG alt="src" SRC = \'./b.png?v=2\' src="./second.png"/>',
      '<img data-src="./lazy.png" src="./c.png"> <img srcset="./d.png 2x"> <img src=./e.png> <image src="./f.png">',
      '<img src="/images/g.png"> <img src="//host/h.png">',
      '```html',
      '<img src="./code.png">',
      '```',
      '`<img src="./inline.png">`',
    ].join('\n')
    expect(read(raw)).toEqual([
      ['./a.png', 'local', './a.png'],
      ['./b.png?v=2', 'local', './b.png?v=2'],
      ['./c.png', 'local', './c.png'],
      ['/images/g.png', 'site', '/images/g.png'],
      ['//host/h.png', 'other', '//host/h.png'],
    ])
  })

  it('reads no img written on several lines', () => {
    expect(read('<img\n  src="./a.png">')).toEqual([])
  })

  it('places a value at its place unless it holds a character reference', () => {
    expect(deckImageSources('<img src="./a&amp;b.png"> <img src="./c&d.png">').map(source => [source.value, source.placed])).toEqual([
      ['./a&amp;b.png', false],
      ['./c&d.png', true],
    ])
  })

  it('replaces the src of an img in the text sent, its query kept, and reports no path left', () => {
    const raw = '# A\n\n<img alt="A" src="./a.png?v=2">\n'
    const names = namesOf(raw)
    const { text, unplaced, left } = withImageSources(raw, names)
    expect([unplaced, left]).toEqual([[], []])
    expect(text).toBe(`# A\n\n<img alt="A" src="/media/${names.get('./a.png')}?v=2">\n`)
    expect(unreadImagePaths(raw)).toEqual([])
  })
})

const HEADING = '---\nsyntax:\n  split: heading\n---\n'
const SEPARATOR = '---\ntitle: T\n---\n'

/** The `src` of each image the renderer draws from a deck, decoded. */
async function renderedImages(raw: string): Promise<string[]> {
  const meta = splitFrontmatter(raw).data
  const found: string[] = []
  const visit = (node: any) => {
    if (node?.tag === 'img')
      found.push(decodeURI(node.props.src))
    for (const child of [...(node?.children ?? []), ...(node?.verticalSlides ?? []), ...(node?.body ? [node.body] : [])])
      visit(child)
  }
  for (const slide of await PARSERS[parserIdFor(meta)].parse(raw, meta))
    visit(slide)
  return found
}

describe('the images of a deck written by reference (deckImageSources)', () => {
  it('reads in a heading deck each definition an image uses, on any slide, its label read as markdown reads it', () => {
    const raw = `${HEADING}## One\n\n![A][logo] ![b][] ![straße]\n\n## Two\n\nText\n[LOGO]: ./a.png "Title"\n[b]: <./b c.png?v=2>\n[STRASSE]: ./s.png\n[link]: ./l.png`
    expect(read(raw)).toEqual([
      ['./a.png', 'local', './a.png'],
      ['./b c.png?v=2', 'local', './b c.png?v=2'],
      ['./s.png', 'local', './s.png'],
    ])
  })

  it('reads no definition in fenced code, in the front matter or that an image of inline code uses', () => {
    expect(read(`${SEPARATOR}![a][a] \`![b][b]\`\n\n\`\`\`\n[a]: ./code.png\n\`\`\`\n[b]: ./b.png`)).toEqual([])
    expect(read('---\n[a]: ./a.png\n---\n![a][a]')).toEqual([])
  })

  it('places a destination at its place unless it holds a character reference', () => {
    expect(deckImageSources('![a][a] ![b][b]\n\n[a]: ./a&amp;b.png\n[b]: ./c&d.png').map(source => [source.value, source.placed])).toEqual([
      ['./a&amp;b.png', false],
      ['./c&d.png', true],
    ])
  })

  it('reads each definition of a label an image uses', () => {
    expect(read('![a][a]\n\n[a]: ./first.png\n[a]: ./second.png').map(([value]) => value)).toEqual(['./first.png', './second.png'])
  })

  it('replaces the destination in the text sent, and reports as unread a definition that links use alone', () => {
    const raw = '![A][logo] [B][file]\n\n[logo]: <./a.png>\n[file]: ./b.png\n'
    const names = namesOf(raw)
    const { text, unplaced, left } = withImageSources(raw, names)
    expect([unplaced, left]).toEqual([[], []])
    expect(text).toBe(`![A][logo] [B][file]\n\n[logo]: </media/${names.get('./a.png')}>\n[file]: ./b.png\n`)
    expect(unreadImagePaths(raw).map(({ value }) => value)).toEqual(['./b.png'])
  })

  // The core reads fewer definitions than the renderer uses, never more: the
  // renderer of a separator deck also uses a definition after `***`, a comment
  // closed on its line or a setext underline, and one in a component for the
  // images of that component and after it. Any renderer of the deck format has
  // to pass this test.
  const cases: Array<[string, string, boolean]> = [
    ['heading, another slide', `${HEADING}## A\n\n![x][a]\n\n## B\n\nText\n[a]: ./a.png`, true],
    ['heading, after a list', `${HEADING}## A\n\n![x][a]\n\n- item\n[a]: ./a.png`, true],
    ['separator, same slide', `${SEPARATOR}![x][a]\n\n[a]: ./a.png`, true],
    ['separator, another slide', `${SEPARATOR}![x][a]\n\n---\n\n[a]: ./a.png`, false],
    ['separator, after a paragraph', `${SEPARATOR}![x][a]\n\nText\n[a]: ./a.png`, false],
    ['separator, after a heading', `${SEPARATOR}![x][a]\n\n# T\n[a]: ./a.png`, true],
    ['separator, in a component, image before', `${SEPARATOR}![x][a]\n\n::Columns\n[a]: ./a.png\n::`, false],
    ['separator, in a component, image in it', `${SEPARATOR}::Columns\n[a]: ./a.png\n\n![x][a]\n::`, false],
    ['separator, after an annotation', `${SEPARATOR}:layout{name="split"}\n[a]: ./a.png\n\n![x][a]`, true],
    ['separator, after a closing ::', `${SEPARATOR}![x][a]\n\n::Columns\nA\n::\n[a]: ./a.png`, true],
    ['separator, after a closing fence', `${SEPARATOR}![x][a]\n\n\`\`\`\nc\n\`\`\`\n[a]: ./a.png`, true],
    ['separator, after definitions', `${SEPARATOR}![x][a] ![y][b]\n\n[b]: ./b.png\n[a]: ./a.png`, true],
    ['separator, after a definition after a heading', `${SEPARATOR}![x][a] ![y][b]\n\n# T\n[b]: ./b.png\n[a]: ./a.png`, true],
    ['separator, after a list', `${SEPARATOR}![x][a]\n\n- item\n[a]: ./a.png`, false],
    ['separator, after a table', `${SEPARATOR}![x][a]\n\n| a |\n|---|\n| b |\n[a]: ./a.png`, false],
    ['separator, after an HTML block', `${SEPARATOR}![x][a]\n\n<div>\nx\n</div>\n[a]: ./a.png`, false],
    ['separator, after ***', `${SEPARATOR}![x][a]\n\n***\n[a]: ./a.png`, false],
    ['separator, after a comment', `${SEPARATOR}![x][a]\n\n<!-- c -->\n[a]: ./a.png`, false],
    ['separator, after a setext underline', `${SEPARATOR}![x][a]\n\nT\n===\n[a]: ./a.png`, false],
    ['both, shortcut and collapsed', `${SEPARATOR}![a] ![a][] ![a] (x)\n\n[A]: ./a.png`, true],
    ['both, link alone', `${SEPARATOR}[x][a]\n\n[a]: ./a.png`, false],
    ['both, encoded destination', `${SEPARATOR}![x][a]\n\n[a]: ./a%20b.png`, true],
  ]
  for (const [name, raw, readByCore] of cases) {
    it(`reads the definitions the renderer uses, never more: ${name}`, async () => {
      const decoded = (values: string[]) => [...new Set(values.map(value => decodeURI(value)))].sort()
      const core = decoded(deckImageSources(raw).map(source => source.value))
      const rendered = decoded(await renderedImages(raw))
      expect(rendered).toEqual(expect.arrayContaining(core))
      expect(core).toEqual(readByCore ? rendered : [])
    })
  }
})

describe('the first slide of each uploaded image (uploadedImageSlides)', () => {
  const name = (digit: number) => `${String(digit).repeat(32)}.png`
  const front = `---\nparser: %\nbackgrounds:\n  title: /media/${name(1)}\n---\n\n`

  it.each([
    ['heading', '## One\n\n', '## Two\n\n', '## Three\n\n'],
    ['separator', '# One\n\n', '---\n\n# Two\n\n', '---\n\n# Three\n\n'],
  ])('counts the slides of a %s deck, without the front matter', (parser, one, two, three) => {
    const raw = `${front.replace('%', parser)}${one}Text\n\n${two}![](/media/${name(2)}) ![](/media/${name(3)}#star)\n\n${three}![](/media/${name(2)}) ![](/media/${name(4)}?v=1)\n`
    expect(Object.fromEntries(uploadedImageSlides(raw))).toEqual({ [name(1)]: 0, [name(2)]: 2, [name(3)]: 2, [name(4)]: 3 })
  })

  it('gives an image by reference the slide that uses it first', () => {
    const raw = `${HEADING}## One\n\nText\n\n## Two\n\n![a][logo]\n\n## Three\n\n![b][logo]\n\n[logo]: /media/${name(2)}\n`
    expect(Object.fromEntries(uploadedImageSlides(raw))).toEqual({ [name(2)]: 2 })
  })
})

describe('the attributes of the registry that take an image', () => {
  const components: DeckComponent[] = [...BUILT_IN_COMPONENTS, ...SCHEMA_COMPONENTS, ...STORYBOOK_EXTENSION.components!]
  const attributes = [
    ...DECK_ANNOTATIONS.flatMap(annotation => (annotation.images ?? []).map(name => `${annotation.tag}.${name}`)),
    ...components.flatMap(component => [
      ...(component.images ?? []),
      ...Object.entries(component.layout?.attributes ?? {}).filter(([, to]) => to === 'src').map(([from]) => from),
    ].map(name => `${component.name}.${name}`)),
    ...Object.entries(LEGACY_COMPONENTS).filter(([, read]) => read({ src: 'x' }).src === 'x').map(([name]) => `${name}.src`),
  ]

  it('has each one in the table of this test', () => {
    expect([...new Set(attributes)].sort()).toEqual(Object.keys(IMAGE_ATTRIBUTES).sort())
  })

  it.each(Object.entries(IMAGE_ATTRIBUTES))('reads ./a.png in %s', (_, [kind, raw]) => {
    if (kind === 'page') {
      expect(deckImageSources(raw)).toEqual([])
      expect(unreadImagePaths(raw).map(path => path.value)).toEqual(['./a.png'])
    }
    else {
      expect(read(raw)).toEqual([['./a.png', 'local', './a.png']])
    }
  })
})

describe('the relative paths of images the deck does not read (unreadImagePaths)', () => {
  it('reads the src of an HTML element other than an img, a reference definition and the src of a media that is a page', () => {
    const raw = [
      '<video src="./a.png"> <img data-src="./b.png" src="./read.png">',
      '[ref]: ./c.png',
      ':layout{src="./demo.html"}',
      '::Iframe{src="./demo.html"}',
      '::',
      '::StoryFrame{story="x" src="./repli.png"}',
      '::',
      '<img src="/images/a.png"> [other]: https://e.org/a.png',
    ].join('\n')
    const lines = raw.split('\n')
    expect(unreadImagePaths(raw).map(({ value, line, column, length }) => [value, lines[line - 1]!.slice(column, column + length)])).toEqual([
      ['./a.png', './a.png'],
      ['./b.png', './b.png'],
      ['./c.png', './c.png'],
      ['./demo.html', './demo.html'],
      ['./demo.html', './demo.html'],
      ['./repli.png', './repli.png'],
    ])
  })
})

describe('the text sent to an instance (withImageSources)', () => {
  const raw = [
    '---',
    'title: T',
    'brand:',
    '  operator: \'./o.svg\'',
    '---',
    '',
    '# A',
    '',
    '![x](<./a b.png>) ![y](./a.png?v=2) ![z](./icons.svg#star) ![w](/images/w.png)',
    '',
    ':layout{media="right" src="./l.png" alt="L"}',
    '',
  ].join('\n')

  it('replaces each local source at its place, its query or fragment kept', () => {
    const names = namesOf(raw)
    const { text, unplaced } = withImageSources(raw, names)
    expect(unplaced).toEqual([])
    expect(text).toContain(`  operator: '/media/${names.get('./o.svg')}'`)
    expect(text).toContain(`![x](</media/${names.get('./a b.png')}>) ![y](/media/${names.get('./a.png')}?v=2) ![z](/media/${names.get('./icons.svg')}#star) ![w](/images/w.png)`)
    expect(text).toContain(`:layout{media="right" src="/media/${names.get('./l.png')}" alt="L"}`)
  })

  it('replaces an image written after inline code on its line at its place', () => {
    const line = 'Voir `code` et ![x](./a.png)'
    const text = `---\ntitle: T\n---\n\n# A\n\n${line}\n`
    const names = namesOf(text)
    expect(withImageSources(text, names).text).toContain(`Voir \`code\` et ![x](/media/${names.get('./a.png')})`)
  })

  it('keeps the text as written outside the places of the local sources', () => {
    const names = namesOf(raw)
    const sentLines = withImageSources(raw, names).text.split('\n')
    const lines = raw.split('\n')
    const places = new Map<number, ImageSource[]>()
    for (const source of deckImageSources(raw)) {
      if (source.source.kind === 'local' && source.placed)
        places.set(source.line, [...(places.get(source.line) ?? []), source])
    }
    expect(places.size).toBeGreaterThan(1)
    expect(sentLines).toHaveLength(lines.length)
    lines.forEach((line, index) => {
      const at = places.get(index + 1) ?? []
      // The local line and the sent line, each cut around the places of its sources.
      const kept: string[] = []
      const sent: string[] = []
      let from = 0
      let rest = sentLines[index]!
      for (const { column, length, source } of at) {
        const written = source.kind === 'local' ? `/media/${names.get(source.path)}${source.suffix}` : ''
        kept.push(line.slice(from, column))
        from = column + length
        const found = rest.indexOf(written)
        expect(found).toBeGreaterThanOrEqual(0)
        sent.push(rest.slice(0, found))
        rest = rest.slice(found + written.length)
      }
      expect([...sent, rest]).toEqual([...kept, line.slice(from)])
    })
  })

  it('gives the place in the text of each local source it keeps as written', () => {
    const names = new Map([['./a.png', namesOf(raw).get('./a.png')!]])
    const { text, left } = withImageSources(raw, names)
    expect(left.map(({ line, column, length }) => text.split('\n')[line - 1]!.slice(column, column + length))).toEqual(['./o.svg', './a b.png', './icons.svg#star', './l.png'])
  })

  it('returns as unplaced the local sources of a front matter that reads otherwise once replaced', () => {
    const { unplaced } = withImageSources('---\ntitle: T\nbrand:\n  operator: ./o.svg\n---\n\n# A\n', new Map([['./o.svg', 'x: y']]))
    expect(unplaced.map(source => [source.value, source.placed])).toEqual([['./o.svg', false]])
  })

  it('writes names that referencedImages of the studio reads', () => {
    const names = namesOf(raw)
    const { text } = withImageSources(raw, names)
    expect(referencedImages(text)).toEqual(expect.arrayContaining([...names.values()]))
  })
})

describe('the relative paths of images left in a text (leftImagePaths)', () => {
  it('reads the paths of the forms deckImageSources does not read', () => {
    const text = '<img src=./a.png> [![x](./b.png)](https://e.org) ![a [b] c](./c.png)\n[télécharger](./d.png) ./e.jpeg https://e.org/f.png /images/g.png'
    expect(leftImagePaths(text).map(path => [path.value, text.split('\n')[path.line - 1]!.slice(path.column, path.column + path.length)])).toEqual([
      ['./a.png', './a.png'],
      ['./b.png', './b.png'],
      ['./c.png', './c.png'],
      ['./d.png', './d.png'],
      ['./e.jpeg', './e.jpeg'],
    ])
  })

  it('reads none in a text sent without a relative path of an image', () => {
    const raw = '---\ntitle: T\nbrand:\n  operator: ./o.svg\n---\n\n![x](./a.png?v=2) ![y](/images/y.png)\n'
    expect(leftImagePaths(withImageSources(raw, namesOf(raw)).text)).toEqual([])
    expect(leftImagePaths(raw).map(path => path.value)).toEqual(['./o.svg', './a.png?v=2'])
  })
})

const DECK_FOLDERS = ['test/unit/fixtures', 'test/e2e/fixtures/decks']
const DECKS = DECK_FOLDERS.flatMap(folder => readdirSync(folder).filter(name => name.endsWith('.md')).map(name => join(folder, name)))
const ANGLE_BRACKETS = ['![x](</images/a.png>)', '![x](<./a b.png>)', `![x](<${UPLOADED}>)`]

describe('the other readers of the images of a text', () => {
  it('finds in referencedImages each uploaded and /images/ source, between angle brackets too', () => {
    for (const raw of [...DECKS.map(file => readFileSync(file, 'utf8')), ...ANGLE_BRACKETS]) {
      const read = referencedImages(raw)
      for (const { value, source } of deckImageSources(raw)) {
        const path = value.split(/[?#]/)[0]!
        if (source.kind === 'uploaded')
          expect(read).toContain(path.slice('/media/'.length))
        if (source.kind === 'site' && path.startsWith('/images/'))
          expect(read).toContain(decodeURIComponent(path.slice(1)))
      }
    }
    expect(referencedImages('![x](</images/a.png>)')).toEqual(['images/a.png'])
  })

  it('finds in referencedDeckAssets each source of the deck assets', () => {
    for (const raw of [...DECKS.map(file => readFileSync(file, 'utf8')), ...ANGLE_BRACKETS]) {
      const assets = referencedDeckAssets(raw)
      for (const { value } of deckImageSources(raw)) {
        const path = value.split(/[?#]/)[0]!
        if (/^\/(?:images|backgrounds|pictograms)\//.test(path))
          expect(assets).toContain(path)
      }
    }
  })

  it.each(DECKS)('finds among the sources of %s each image the renderers load', async (file) => {
    const raw = readFileSync(file, 'utf8')
    const meta = splitFrontmatter(raw).data as Record<string, unknown>
    const slides = await PARSERS[parserIdFor(meta)].parse(raw, meta)
    const values = deckImageSources(raw).map(source => source.value.trim())
    const images = loadedImages(slides, { backgrounds: meta.backgrounds as never, brand: meta.brand })
    expect(images.filter(url => !values.includes(url))).toEqual([])
  })
})

describe('the text pull writes (withPulledImages)', () => {
  const name = (digit: string, ext = 'png') => `${digit.repeat(32)}.${ext}`
  const raw = [
    '---',
    'title: T',
    'brand:',
    `  operator: '/media/${name('1', 'svg')}'`,
    '---',
    '',
    '# A',
    '',
    `![x](/media/${name('2')}) ![y](</media/${name('3')}>) ![q](/media/${name('4')}?v=2) ![u](/media/unknown.png)`,
    '',
    `<img alt="H" src="/media/${name('5')}">`,
    '',
    `![R][logo]`,
    '',
    `[logo]: /media/${name('6')}`,
    '',
    `:layout{media="right" src="/media/${name('7')}" alt="L"}`,
    '',
    `::StoryFrame{src="/media/${name('8')}" type="image"}`,
    '::',
    '',
  ].join('\n')
  const names = new Set(['1', '2', '3', '4', '5', '6', '7', '8'].map(digit => name(digit, digit === '1' ? 'svg' : 'png')))

  it('writes each placed uploaded image as media/<name>, and leaves a query, an unknown name and a name it did not pull', () => {
    const pulled = withPulledImages(raw, names)
    for (const digit of ['2', '3', '5', '6', '7', '8'])
      expect(pulled).toContain(`media/${name(digit)}`)
    expect(pulled).toContain(`operator: 'media/${name('1', 'svg')}'`)
    expect(pulled).toContain(`![q](/media/${name('4')}?v=2)`)
    expect(pulled).toContain('![u](/media/unknown.png)')
    expect(withPulledImages(raw, new Set())).toBe(raw)
    expect(withPulledImages(raw, new Set([`${name('4')}?v=2`]))).toBe(raw)
  })

  it('gives back the published text through withImageSources, for each form of source', () => {
    const pulled = withPulledImages(raw, names)
    const back = new Map([...names].map(file => [`media/${file}`, file]))
    expect(withImageSources(pulled, back)).toMatchObject({ text: raw, unplaced: [] })
  })

  it('leaves a source of the front matter written in another form', () => {
    const other = `---\ntitle: T\nbrand: { operator: /media/${name('1', 'svg')} }\n---\n\n# A\n`
    expect(withPulledImages(other, names)).toBe(other)
  })
})

describe('an image written in the YAML head of a block', () => {
  const deck = (...head: string[]) => ['---', 'title: A', '---', '', '::Image', '---', ...head, '---', '::', ''].join('\n')

  it.each([
    ['plain', 'src: ./a.png', './a.png'],
    ['between double quotes', 'src: "./a.png"', './a.png'],
    ['between single quotes', 'src: \'./a.png\'', './a.png'],
    ['with a query', 'src: ./a.png?v=2', './a.png?v=2'],
  ])('reads it and writes its uploaded name in place, %s', (_, line, written) => {
    const raw = deck(line, 'alt: A')
    expect(read(raw)).toEqual([[written, 'local', written]])
    const { text, unplaced } = withImageSources(raw, namesOf(raw))
    expect(unplaced).toEqual([])
    expect(text.split('\n')[6]).toBe(line.replace('./a.png', `/media/${namesOf(raw).get('./a.png')}`))
  })

  it.each([
    ['a block scalar', ['src: >-', '  ./a.png']],
    ['a value with an escape', ['src: "./a\\u002Epng"']],
  ])('leaves %s as written and says so', (_, head) => {
    const raw = deck(...head)
    const { text, unplaced } = withImageSources(raw, namesOf(raw))
    expect(text).toBe(raw)
    expect(unplaced.map(source => source.value)).toEqual(['./a.png'])
  })

  it('places a page of the head on its value', () => {
    const raw = ['---', 'title: A', '---', '', '::Iframe', '---', 'src: ./page.html', '---', '::', ''].join('\n')
    expect(unreadImagePaths(raw)).toEqual([{ value: './page.html', line: 7, column: 5, length: 11 }])
  })

  it('reads the value of the head, not the one between braces it replaces', () => {
    const raw = ['---', 'title: A', '---', '', '::Image{src="./braces.png"}', '---', 'src: ./head.png', '---', '::', ''].join('\n')
    expect(read(raw).map(([value]) => value)).toEqual(['./head.png'])
  })
})
