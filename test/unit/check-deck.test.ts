import type { CheckedBlock, DeckProblem } from '@vignettes/core/deck'
import { readdirSync, readFileSync } from 'node:fs'
import { BLOCKING_CODES, blockingProblems, checkDeck, checkDeckFiles, checkDeckWrite, componentMentions, deckCheckProblems, deckCheckRequests, deckImageSources, DeckWriteError, MAX_DECK_LENGTH, MAX_JSON_BODY_BYTES, PARAGRAPH_BRACKET_LIMIT, parserIdFor, prepareDeckWrite, PROBLEM_CODES, problemCode, registerDeckComponents, registerDeckExtension, resetDeckComponents, resetDeckExtensions, splitFrontmatter, TABLE_CELL_LIMIT, writtenComponentNames } from '@vignettes/core/deck'
import { MAX_MEDIA_BYTES } from '@vignettes/core/media'
import { setIconFallbackTheme } from '@vignettes/core/theme'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_COMPONENTS } from '@vignettes/storybook/components'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listedFrontmatterProblems } from '../../packages/editor/src/utils/editor-frontmatter'
import { PARSERS } from '../../packages/nuxt/src/runtime/utils/slide-ast.ts'
import { unknownDeckComponents } from '../../packages/nuxt/src/runtime/utils/slide-map.ts'
import { DEMO_CHECK_EXTENSION } from './helpers/demo-check.ts'

const placed = (problem: DeckProblem) => [problem.check, problem.severity, problem.line]

describe('checkDeck on an HTML comment', () => {
  // The line of each problem counts from the first line below the frontmatter.
  const codes = (text: string) => checkDeck(`---\ntitle: A\n---\n${text}`).map(problem => [problemCode(problem), problem.line - 3])
  const LINK = '[a](javascript:alert)'

  it.each([
    ['a refused link on one line', `<!-- ${LINK} -->`],
    ['a refused link after a blank line', `<!--\n\n${LINK}\n-->`],
    ['a block without its closing quote', '<!--\n::Quote{author="X\n-->'],
    ['a block left open', '<!--\n::Quote\n-->'],
    ['code left open', '<!--\n```js\n-->\n\n::Quote\n::'],
    ['a comment after text', `Texte <!-- ${LINK} --> suite`],
    ['the line that ends a comment', `<!-- a --> ${LINK}`],
    ['a comment in a block', `::Quote\n<!--\n\n${LINK}\n-->\n::`],
    ['the YAML head of a block of this comment', '::Quote\n<!--\n::Quote\n---\nhref: "javascript:alert(1)"\n---\n::\n-->\n::'],
  ])('finds no problem in %s', (_, raw) => {
    expect(codes(raw)).toEqual([])
  })

  it.each([
    ['after the comment on its line', `Texte <!-- a --> ${LINK}`, 1],
    ['between two comments', `<!-- a -->\n\n${LINK}\n\n<!-- b -->`, 3],
    ['in a list that follows a comment left open after text', `Texte <!-- a\n- ${LINK}\n-->`, 2],
    ['past the block of a comment', `::Quote\n<!--\n::\n\n${LINK} -->`, 5],
    ['after a comment without its end', `<!-- a\n\n---\n\n${LINK}\n\n<!-- b -->`, 5],
    ['after an escaped opening', `\\<!-- ${LINK} -->`, 1],
    ['after an opening in inline code', `\`<!--\` ${LINK} -->`, 1],
  ])('finds a refused link %s', (_, raw, line) => {
    expect(codes(raw)).toEqual([[PROBLEM_CODES.refused, line]])
  })

  it('finds the missing frontmatter of a deck that starts with a comment', () => {
    expect(checkDeck('<!-- relu -->\n---\ntitle: A\n---\n\n## Un\n').map(problem => [problem.check, problem.line, problem.severity])).toEqual([['frontmatter', 1, 'error']])
  })
})

describe('checkDeck on the icons of the theme', () => {
  beforeEach(() => registerDeckComponents(SCHEMA_COMPONENTS))
  afterEach(() => {
    resetDeckComponents()
    setIconFallbackTheme()
  })

  const outside = (raw: string) => checkDeck(raw).filter(problem => problem.check === 'icon-outside-theme')

  it('warns on an icon whose collection the theme does not name, on its value', () => {
    const raw = '---\ntitle: A\ntheme: dsfr\n---\n\nTexte :i{name="fluent:home-24-regular"} et :i{name="ri:home-line"}\n\n::Step{icon="fluent:star-24-regular"}\n::\n'
    expect(outside(raw).map(problem => [problem.severity, problem.line, problem.column, problem.length, problem.check === 'icon-outside-theme' && problem.icon])).toEqual([
      ['warning', 6, 15, 22, 'fluent:home-24-regular'],
      ['warning', 8, 13, 22, 'fluent:star-24-regular'],
    ])
    expect(blockingProblems(checkDeck(raw))).toEqual([])
  })

  it('places an icon of a YAML head on its value, and names the default theme of a deck without one', () => {
    const raw = '---\ntitle: A\n---\n\n::Step\n---\nicon: "fluent:star-24-regular"\ntitle: B\n---\n::\n'
    expect(outside(raw).map(problem => [problem.line, problem.column, problem.length, problem.check === 'icon-outside-theme' && problem.theme])).toEqual([[7, 7, 22, 'minimal']])
  })

  it('warns on no icon of a deck whose theme is unknown', () => {
    expect(outside('---\ntitle: A\ntheme: brand-x\n---\n\n:i{name="mdi:home"}\n')).toEqual([])
  })

  it('judges the icons of a deck whose theme is unknown by the fallback theme of the host', () => {
    setIconFallbackTheme('dsfr')
    const raw = '---\ntitle: A\ntheme: brand-x\n---\n\n:i{name="mdi:home"} :i{name="ri:home-line"}\n'
    expect(outside(raw).map(problem => problem.check === 'icon-outside-theme' && [problem.icon, problem.theme])).toEqual([['mdi:home', 'brand-x']])
  })

  it('leaves an empty icon to the check of the attributes, and names the collection of the class form', () => {
    expect(outside('---\ntitle: A\ntheme: dsfr\n---\n\n:i{name=""}\n')).toEqual([])
    expect(outside('---\ntitle: A\ntheme: dsfr\n---\n\n:i{name="fluent-home"}\n').map(problem => problem.check === 'icon-outside-theme' && problem.collection)).toEqual(['fluent'])
    expect(outside('---\ntitle: A\ntheme: dsfr\n---\n\n:i{name="home"}\n').map(problem => problem.check === 'icon-outside-theme' && problem.collection)).toEqual([undefined])
  })
})

describe('checkDeck', () => {
  it('finds the problems of each check, in the order of the text', () => {
    const raw = [
      '---',
      'title: A',
      'center: true',
      '---',
      '',
      '## Une image',
      ':layout{media="right"}',
      '',
      '::Quote{author="X}',
      '::',
      '',
      '::Fragments{efect="grow"}',
      '::',
      '',
      '::Image{src="javascript:alert(1)"}',
      '::',
      '',
      '::Columns',
      'Texte',
    ].join('\n')
    expect(checkDeck(raw).map(placed)).toEqual([
      ['legacy', 'info', 3],
      ['layout', 'error', 7],
      ['malformed', 'error', 9],
      ['component-attribute', 'warning', 12],
      ['refused', 'error', 15],
      ['unclosed', 'error', 18],
    ])
  })

  it('finds nothing in a deck written in the current format', () => {
    expect(checkDeck('---\ntitle: A\n---\n\n## Une diapositive\n\nTexte\n')).toEqual([])
  })

  it('reads a list of objects in the frontmatter', () => {
    expect(checkDeck('---\ntitle: A\nauthors:\n  - name: Ada\n    role: Autrice\n---\n\n# A\n').filter(problem => problem.severity === 'error')).toEqual([])
  })

  it('places a frontmatter refusal on the line of its key, or of its nearest parent written on a line', () => {
    registerDeckExtension(STORYBOOK_EXTENSION)
    const raw = '---\ntitle: A\nstorybook: "javascript:alert(1)"\nreveal:\n  width: large\n  dependencies:\n    - src: "data:text/javascript,x"\n---\n'
    expect(checkDeck(raw).map(problem => [...placed(problem), problem.check === 'frontmatter' && problem.key])).toEqual([
      ['frontmatter', 'error', 3, 'storybook'],
      ['frontmatter', 'error', 5, 'reveal.width'],
    ])
    resetDeckExtensions()
  })

  it('places a missing title on the first line, an unreadable YAML block where the parser stops, and an unclosed block on its heading', () => {
    expect(checkDeck('## Sans titre\n').map(placed)).toEqual([['frontmatter', 'error', 1]])
    expect(checkDeck('---\ntitle: A\nlang: fr\n  theme: dsfr\n---\n').map(placed)).toEqual([['frontmatter', 'error', 4]])
    expect(checkDeck('---\ntitle: [A\n---\n').map(placed)).toEqual([['frontmatter', 'error', 2]])
    expect(checkDeck('---\ntitle: A\n\n# Titre\n\n---\n## Suite\n').map(placed)).toEqual([['frontmatter', 'error', 4]])
  })

  it('writes nothing to the console', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(method => vi.spyOn(console, method))
    checkDeck('---\ntitle: [A\n---\n')
    checkDeck('---\ntheme: [A]\n---\n')
    try {
      expect(spies.flatMap(spy => spy.mock.calls)).toEqual([])
    }
    finally {
      spies.forEach(spy => spy.mockRestore())
    }
  })

  it('reports a theme absent from the themes of the repository as an info, on its line', () => {
    expect(checkDeck('---\ntitle: A\ntheme: maison\n---\n').map(problem => [...placed(problem), problem.check === 'unknown-theme' && problem.theme])).toEqual([
      ['unknown-theme', 'info', 3, 'maison'],
    ])
  })

  it('reports an unknown component as a warning, wherever it is written', () => {
    const raw = '---\ntitle: A\n---\n\n## Un\n\n::Callout\nTexte\n::\n\nUn :badge{text="x"} et :Callout\n'
    expect(checkDeck(raw).map(problem => [...placed(problem), problem.column])).toEqual([
      ['unknown-component', 'warning', 7, 0],
      ['unknown-component', 'warning', 11, 3],
      ['unknown-component', 'warning', 11, 23],
    ])
  })

  it('reports lines over the limit of closing brackets as an error, on the line they start on', () => {
    const deck = `---\ntitle: A\n---\n\n## Un\n\nTexte\n${']'.repeat(PARAGRAPH_BRACKET_LIMIT + 1)}\n\nFin\n`
    expect(checkDeck(deck).map(problem => [problemCode(problem), problem.severity, problem.line])).toEqual([['too-many-brackets', 'error', 7]])
  })

  it('reports tables over the limit of cells in all as an error, on the header of the table that passes it', () => {
    const table = (rows: number) => `| n | texte |\n|---|---|\n${Array.from({ length: rows }, (_, i) => `| ${i} | ligne |`).join('\n')}\n`
    const half = TABLE_CELL_LIMIT / 4 - 1
    const within = `---\ntitle: A\n---\n\n## Un\n\n${table(half)}\n## Deux\n\n${table(half)}`
    expect(checkDeck(within)).toEqual([])
    const over = `${within}\n## Trois\n\n${table(1)}`
    expect(checkDeck(over).map(problem => [problemCode(problem), problem.severity, problem.line])).toEqual([['too-many-table-cells', 'error', over.split('\n').indexOf('## Trois') + 3]])
  })

  it('counts the cells of a table written in a quote or in a list item', () => {
    const rows = Array.from({ length: TABLE_CELL_LIMIT / 2 }, (_, i) => `> | ${i} | ligne |`).join('\n')
    const deck = `---\ntitle: A\n---\n\n## Un\n\n> | n | texte |\n> |---|---|\n${rows}\n`
    expect(checkDeck(deck).map(problemCode)).toContain('too-many-table-cells')
    expect(checkDeck(deck.replaceAll('> |', '  |').replace('  | n |', '- | n |')).map(problemCode)).toContain('too-many-table-cells')
  })

  it('reports a block opened right under a list item or a quote as a warning, on its line', () => {
    const slide = (body: string) => `---\ntitle: A\n---\n\n## Un\n\n${body}\n`
    const found = (body: string) => checkDeck(slide(body)).map(problem => [problemCode(problem), problem.severity, problem.line])
    expect(found('- un\n- deux\n::Notes\nTexte\n::')).toEqual([['block-in-item', 'warning', 9]])
    expect(found('1. un\n   suite\n::Highlight\nTexte\n::')).toEqual([['block-in-item', 'warning', 9]])
    expect(found('> cite\n::Notes\nTexte\n::')).toEqual([['block-in-item', 'warning', 8]])
    expect(found('::::Columns\n:::Column\n- un\n:::Column\nB\n:::\n::::')).toEqual([['block-in-item', 'warning', 10]])
    expect(found('- un\n\n::Notes\nTexte\n::')).toEqual([])
    expect(found('- un\n  ::Highlight\n  Texte\n  ::')).toEqual([])
    expect(found('::Highlight\n- un\n::\n::Notes\nTexte\n::')).toEqual([])
    expect(found('Texte\n::Notes\nTexte\n::')).toEqual([])
    expect(found('- un\n<!-- c -->\n::Notes\nTexte\n::')).toEqual([])
    expect(found('```md\n- un\n::Notes\n```')).toEqual([])
  })

  it.each([
    ['- # Titre'],
    ['-     code'],
    ['> un\n>'],
    ['> ## Titre'],
    ['> ```\n> code\n> ```'],
    ['> - # Titre'],
    ['> | a | b |\n> | --- | --- |\n> | 1 | 2 |'],
  ])('reports nothing for a block under %j, which holds no open paragraph', (above) => {
    expect(checkDeck(`---\ntitle: A\n---\n\n## Un\n\n${above}\n::Notes\nTexte\n::\n`)).toEqual([])
  })

  it.each([['-  un\n  ::Notes'], ['> - un\n::Notes'], ['> ```\n> code\n> ```\n> un\n::Notes'], ['- un\n  - deux\n::Notes'], ['- # Titre\n  suite\n::Notes'], ['- un\n\n  suite\n::Notes']])('reports a block that enters the item or the quote in %j', (text) => {
    expect(checkDeck(`---\ntitle: A\n---\n\n## Un\n\n${text}\nTexte\n::\n`).map(problemCode)).toEqual(['block-in-item'])
  })

  it('names one public code for each problem', () => {
    expect(Object.values(PROBLEM_CODES).flatMap(code => typeof code === 'string' ? [code] : Object.values(code))).toEqual([
      'malformed',
      'component-attribute',
      'unclosed',
      'block-in-item',
      'refused',
      'layout-unknown-attribute',
      'layout-invalid-value',
      'layout-missing-source',
      'layout-unused',
      'layout-behind-needs-image',
      'layout-unknown-scheme',
      'legacy',
      'frontmatter',
      'unknown-component',
      'unknown-theme',
      'icon-outside-theme',
      'too-many-brackets',
      'too-many-table-cells',
      'image-missing',
      'image-outside-deck',
      'image-unreadable',
      'image-type',
      'image-too-large',
      'image-source-other',
      'image-unread',
      'image-not-replaced',
      'image-unplaced',
      'deck-empty',
      'deck-too-long',
      'deck-null-character',
    ])
    expect(checkDeck('---\ntitle: A\n---\n\n:layout{media="right"}\n').map(problemCode)).toEqual(['layout-missing-source'])
  })
})

const coded = (problem: DeckProblem) => [problemCode(problem), problem.severity, problem.line]

describe('checkDeckFiles', () => {
  const raw = [
    '---',
    'title: A',
    'brand: { operator: ./flow.svg }',
    '---',
    '',
    '![a](./missing.png) ![b](../outside.png) ![c](./text.png)',
    '![d](./large.png) ![e](./fine.png) ![f](//host/x.png) ![g](/images/g.png) ![h](./locked.png)',
    '<video src="./html.png">',
    '<img src="./html-missing.png"> <img src="//cdn/x.png"> <img src="./a&amp;b.png">',
    '',
    '![i][ref] [j][link]',
    '',
    '[ref]: ./ref-missing.png',
    '[link]: ./linked.png',
    '',
  ].join('\n')
  const facts = new Map([
    ['./flow.svg', { state: 'read', bytes: 10, type: 'image/svg+xml' }],
    ['./missing.png', { state: 'missing' }],
    ['../outside.png', { state: 'outside' }],
    ['./text.png', { state: 'read', bytes: 10 }],
    ['./large.png', { state: 'read', bytes: MAX_MEDIA_BYTES + 1, type: 'image/png' }],
    ['./fine.png', { state: 'read', bytes: MAX_MEDIA_BYTES, type: 'image/png' }],
    ['./locked.png', { state: 'unreadable' }],
    ['./html-missing.png', { state: 'missing' }],
    ['./ref-missing.png', { state: 'missing' }],
  ] as const)

  it('finds a problem for each local image the command line read, and for each source it does not read', () => {
    expect(checkDeckFiles(raw, new Map(facts)).map(problem => [...coded(problem), problem.check.startsWith('image') && 'value' in problem && problem.value])).toEqual([
      ['image-unplaced', 'error', 3, './flow.svg'],
      ['image-missing', 'error', 6, './missing.png'],
      ['image-outside-deck', 'error', 6, '../outside.png'],
      ['image-type', 'error', 6, './text.png'],
      ['image-too-large', 'error', 7, './large.png'],
      ['image-source-other', 'warning', 7, '//host/x.png'],
      ['image-unreadable', 'error', 7, './locked.png'],
      ['image-unread', 'warning', 8, './html.png'],
      ['image-missing', 'error', 9, './html-missing.png'],
      ['image-source-other', 'warning', 9, '//cdn/x.png'],
      ['image-unplaced', 'error', 9, './a&amp;b.png'],
      ['image-missing', 'error', 13, './ref-missing.png'],
      ['image-unread', 'warning', 14, './linked.png'],
    ])
  })

  it('finds nothing in a comment, and still reads the lines around it', () => {
    const commented = '---\ntitle: A\n---\n\n<!--\n![a](./missing.png) <video src="./html.png">\n-->\n\nTexte <!-- ![a](./missing.png) --> ![c](./text.png)\n'
    expect(checkDeckFiles(commented, new Map(facts)).map(coded)).toEqual([['image-type', 'error', 9]])
    expect(checkDeckWrite(commented, { slug: 'deck' }).map(problem => [...coded(problem), 'value' in problem && problem.value])).toEqual([['image-not-replaced', 'warning', 9, './text.png']])
  })

  it('reads the HTML after a comment on its line, which the slide shows, and no definition that images in comments alone use', () => {
    const lines = ['---', 'title: A', '---', '', '<!-- logo --> <img src="./missing.png"> <!-- <img src="./text.png"> -->', '', '<!-- ![a][plan] -->', '', '[plan]: ./missing.png', '']
    expect(checkDeckFiles(lines.join('\n'), new Map(facts)).map(coded)).toEqual([['image-missing', 'error', 5]])
    expect(checkDeckFiles([...lines, '![a][plan]', ''].join('\n'), new Map(facts)).map(coded)).toEqual([['image-missing', 'error', 5], ['image-missing', 'error', 9]])
    const after = '<!-- a --> <video src="./html.png">\n\n<!-- b --> <img src="./text.png">\n'
    expect(checkDeckFiles(after, new Map()).map(coded)).toContainEqual(['image-unread', 'warning', 1])
    expect(checkDeckWrite(after, { slug: 'deck' }).map(coded)).toEqual([['image-not-replaced', 'warning', 3]])
  })

  it('finds nothing in a deck without an image source', () => {
    expect(checkDeckFiles('---\ntitle: A\n---\n\n# B\n', new Map())).toEqual([])
  })
})

describe('checkDeckWrite', () => {
  it('reports a relative path of an image left in the text sent as a warning, apart from those image-unread reports', () => {
    const sent = '---\ntitle: A\n---\n\n[télécharger](./a.pdf) [![x](./b.png)](https://e.org)\n<video src="./c.png">\n'
    expect(checkDeckWrite(sent, { slug: 'deck' }).map(problem => [...coded(problem), 'value' in problem && problem.value])).toEqual([
      ['image-not-replaced', 'warning', 5, './b.png'],
    ])
  })

  it('reports no path inside the place of a local source left in the text, which checkDeckFiles reports', () => {
    const sent = '# A\n\n![a](</media/0.png>) ![b](<./a b.png>)\n'
    expect(checkDeckWrite(sent, { slug: 'deck' }).map(problem => 'value' in problem && problem.value)).toEqual(['b.png'])
    expect(checkDeckWrite(sent, { slug: 'deck', left: [{ line: 3, column: 27, length: 9 }] })).toEqual([])
  })

  it('refuses an empty text and a text longer than MAX_DECK_LENGTH, with the reason of prepareDeckWrite', () => {
    expect(checkDeckWrite('', { slug: 'deck' }).map(coded)).toEqual([['deck-empty', 'error', 1]])
    expect(checkDeckWrite('x'.repeat(MAX_DECK_LENGTH), { slug: 'deck' })).toEqual([])
    expect(checkDeckWrite('x'.repeat(MAX_DECK_LENGTH + 1), { slug: 'deck' }).map(coded)).toEqual([['deck-too-long', 'error', 1]])
    expect(() => prepareDeckWrite({ slug: 'deck', raw: '' })).toThrow(expect.objectContaining({ reason: 'empty' }))
    expect(() => prepareDeckWrite({ slug: 'a.b', raw: 'x' })).toThrow(DeckWriteError)
  })

  it('refuses a null character on its line, with the reason of prepareDeckWrite', () => {
    expect(checkDeckWrite('# A\n\nb\0c\n', { slug: 'deck' })).toEqual([{ line: 3, column: 1, length: 1, check: 'deck-null-character', severity: 'error' }])
    expect(() => prepareDeckWrite({ slug: 'deck', raw: '# A\0' })).toThrow(expect.objectContaining({ reason: 'null-character' }))
  })

  it('checks no slug: atelier.fr is the name of a file that check reads', () => {
    expect(checkDeckWrite('# A\n', { slug: 'atelier.fr' })).toEqual([])
    expect(checkDeckWrite('', { slug: 'atelier.fr' }).map(coded)).toEqual([['deck-empty', 'error', 1]])
  })

  it('lets no text that MAX_DECK_LENGTH admits weigh more than MAX_JSON_BODY_BYTES in a request', () => {
    // JSON writes a control character as \u0000, the heaviest form of a UTF-16 code unit: six bytes. The creation sends the folder of the front matter besides the text, and a file name holds at most 255 bytes.
    const heaviest = '\u0000'.repeat(MAX_DECK_LENGTH)
    const creation = JSON.stringify({ slug: 'd'.repeat(255), raw: heaviest, project: heaviest })
    expect(new TextEncoder().encode(creation).length).toBeLessThan(MAX_JSON_BODY_BYTES)
  })
})

describe('writtenComponentNames', () => {
  it('leaves out the HTML elements, the directives of a {…} block and the annotations the parser lifts', () => {
    const raw = '## Un\n\n:subtitle{text="a"}\n\n::div\n::\n\nUn :Strong[mot], un :TBody et [lien]{.a :href="x"}\n\n::Scheme{:arrows="false"}\n::\n\n:badge{text="a :inner b"}\n'
    expect(writtenComponentNames(raw)).toEqual(['TBody', 'Scheme', 'badge'])
  })
})

describe('checkDeck and the checks of the editor and the render', () => {
  const decks = [
    ...readdirSync('test/unit/fixtures').map(name => `test/unit/fixtures/${name}`),
    ...readdirSync('test/e2e/fixtures/decks').map(name => `test/e2e/fixtures/decks/${name}`),
  ].filter(path => path.endsWith('.md'))

  beforeEach(() => registerDeckComponents([...SCHEMA_COMPONENTS, ...STORYBOOK_COMPONENTS]))
  afterEach(() => resetDeckComponents())

  it.each(decks)('find the same unknown components and refused frontmatter keys in %s', async (path) => {
    const raw = readFileSync(path, 'utf8')
    const metadata = splitFrontmatter(raw).data
    const slides = await PARSERS[parserIdFor(metadata)].parse(raw, metadata)
    const problems = checkDeck(raw)
    const place = ({ line, column, length }: { line: number, column: number, length: number }) => [line, column, length]
    expect(problems.filter(problem => problem.check === 'unknown-component').map(place))
      .toEqual(componentMentions(raw, unknownDeckComponents({ slides, metadata })).map(place))
    expect(problems.filter(problem => problem.check === 'frontmatter').map(problem => problem.line))
      .toEqual(listedFrontmatterProblems(raw, key => key).filter(problem => problem.severity === 'error').map(problem => problem.line))
  })
})

describe('the problems that block a publication', () => {
  it('names the codes of severity error', () => {
    expect([...BLOCKING_CODES].sort()).toEqual(['deck-too-heavy', 'frontmatter', 'layout-behind-needs-image', 'layout-missing-source', 'malformed', 'refused', 'too-many-brackets', 'too-many-table-cells', 'unclosed'])
  })

  it('keeps the errors alone', () => {
    const raw = '---\ntitle: T\n---\n\n## Slide\n\n::Columns\nText\n\n::Unknown\nText\n::\n'
    const problems = checkDeck(raw)
    expect(problems.map(problem => problem.severity)).toEqual(expect.arrayContaining(['error', 'warning']))
    expect(blockingProblems(problems).map(problemCode)).toEqual(['unclosed'])
  })

  it('gives each error of checkDeck a blocking code', () => {
    const raw = '---\ntitle: [\n---\n\n## A\n\n:layout{media="right"}\n\n[link](javascript:alert(1))\n\n::Columns\n'
    const errors = blockingProblems(checkDeck(raw))
    expect(errors.length).toBeGreaterThan(0)
    for (const problem of errors)
      expect(BLOCKING_CODES).toContain(problemCode(problem))
  })
})

describe('the time of the checks', () => {
  // Forms that a backtracking reader reads again at every repetition, with the text before and after them.
  it.each([
    ['![', '', ''],
    ['[', '', ''],
    ['\\[', '', ''],
    ['`', 'a ', ''],
    [' :a[', '', ''],
    ['{a}', '', ''],
    [' :a{', '', ''],
    [' :a{', '', '}'],
    [' :a{b="c"}', '', ''],
    [' :a{b=\'', '', ''],
    ['a', '::Quote{', ' b="c"}'],
    [' ', '::Quote{a=', '\'b\'}'],
    [' b="c"', '::Quote{', '}'],
    [' :a[', '', ']{b="c"}'],
    [' :a{b =', '', ''],
    [' :a{b=c d=', '', ''],
    [' :a{b c=', '', ''],
    ['(:a{b=', '', ''],
    ['\\"', ':a{', '}'],
    ['<img ', '', ''],
    ['<a ', '', ''],
    ['<a "', '', ''],
    ['<a b="', '', ''],
    ['<b x>', '', ''],
    ['](', '', ''],
    ['::FullScreenImage{src="a.png"}\n::\n\n---\n\n', '', ''],
    [':layout{story="a"}\n', '', ''],
    ['::a\n', '', ':::\n'.repeat(75_000)],
    ['\n---\na', '', ''],
    ['![a][b]\n\n[b]: c.png\n\n---\n\n', '', ''],
  ])('grows as the length of a text that repeats %j', (form, before, after) => {
    const time = (length: number) => {
      const end = after.length > 1 ? after.slice(0, length) : after
      const raw = `---\ntitle: A\n---\n\n${before}${form.repeat(length / form.length)}${end}\n`
      const start = performance.now()
      checkDeck(raw)
      deckImageSources(raw)
      checkDeckFiles(raw, new Map())
      return performance.now() - start
    }
    time(5000)
    const short = time(20_000)
    // Six times the length: 36 times as long for a square. A duration under half a second says nothing on a busy runner.
    const bound = Math.max(500, 18 * short)
    const start = performance.now()
    let long = time(120_000)
    // A busy machine may hold several readings back; a square holds them all.
    while (long >= bound && performance.now() - start < 10_000)
      long = Math.min(long, time(120_000))
    expect(long).toBeLessThan(bound)
  }, 20_000)
})

describe('the block checks of an extension', () => {
  const extension = (codes: Record<string, 'error' | 'warning'>) => ({
    name: 'demo',
    components: [{ name: 'DemoBlock', group: 'media' as const }],
    blockChecks: [{ component: 'DemoBlock', codes, problems: ({ line, column, length }: CheckedBlock) => [{ code: 'demo-content', message: { fr: 'Contenu', en: 'Content' }, line, column, length }] }],
  })
  const raw = '---\ntitle: A\n---\n\n## Un\n\n::DemoBlock\n::\n'

  afterEach(() => resetDeckExtensions())

  it('join the problems of checkDeck, with the severity of their code', () => {
    registerDeckExtension(extension({ 'demo-content': 'error' }))
    expect(checkDeck(raw)).toEqual([{ check: 'extension', severity: 'error', code: 'demo-content', message: { fr: 'Contenu', en: 'Content' }, line: 7, column: 0, length: 11 }])
  })

  it('throw for a code they do not declare', () => {
    registerDeckExtension(extension({ 'demo-other': 'error' }))
    expect(() => checkDeck(raw)).toThrow(/DemoBlock.*demo-content/)
  })
})

describe('the checks of an extension (deckCheckRequests, deckCheckProblems)', () => {
  const DEMO = DEMO_CHECK_EXTENSION
  const raw = '---\ntitle: A\ndemo: https://index.example\n---\n\n## Un\n\n:layout{src="demo:b"}\n\n## Deux\n\n:layout{src="demo:a"}\n'

  beforeEach(() => registerDeckExtension(DEMO))
  afterEach(() => resetDeckExtensions())

  it('asks each check with references of its scheme for its addresses, with the frontmatter', () => {
    expect(deckCheckRequests(raw)).toEqual([{
      check: DEMO.checks![0],
      references: [{ scheme: 'demo', id: 'b', line: 8, column: 18, length: 1 }, { scheme: 'demo', id: 'a', line: 12, column: 18, length: 1 }],
      addresses: ['https://index.example/index.json'],
      meta: { title: 'A', demo: 'https://index.example' },
    }])
    expect(deckCheckRequests('---\ntitle: A\n---\n\n:layout{src="/a.png"}\n')).toEqual([])
    expect(deckCheckRequests('---\ntitle: A\n---\n\n<!--\n:layout{src="demo:b"}\n-->\n')).toEqual([])
    expect(checkDeck(raw)).toEqual([])
  })

  it('gives the problems of what was read the severity of their code, in the order of the text', () => {
    const requests = deckCheckRequests(raw)
    const problems = deckCheckProblems(requests, new Map([['https://index.example/index.json', { state: 'read', body: ['b'] }]]))
    expect(problems).toEqual([{ check: 'extension', severity: 'warning', code: 'demo-unknown', message: { fr: 'a inconnu', en: 'a unknown' }, line: 12, column: 18, length: 1 }])
    expect(problemCode(problems[0]!)).toBe('demo-unknown')
    expect(deckCheckProblems(requests, new Map([['https://index.example/index.json', { state: 'failed', reason: 'status' }]])).map(problem => [problem.severity, problem.line])).toEqual([['info', 8], ['info', 12]])
  })

  it('throws for a code its check does not declare', () => {
    registerDeckExtension({ ...DEMO, checks: [{ ...DEMO.checks![0]!, codes: { 'demo-unchecked': 'info' } }] })
    expect(() => deckCheckProblems(deckCheckRequests(raw), new Map([['https://index.example/index.json', { state: 'read', body: [] }]]))).toThrow(/demo-unknown/)
  })
})
