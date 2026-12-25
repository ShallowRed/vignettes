/* eslint-disable no-template-curly-in-string -- `${…}` is the snippet placeholder syntax */
import type { TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { hasNextSnippetField, hasPrevSnippetField } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { CHART_COMPONENTS } from '@vignettes/charts/components'
import { parserIdFor, registerDeckComponents, resetDeckComponents, slideRanges, splitFrontmatter, splitSlides } from '@vignettes/core/deck'
import { slideAtLine } from '@vignettes/nuxt/slide-map'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_COMPONENTS } from '@vignettes/storybook/components'
import { afterEach, describe, expect, it } from 'vitest'
import { annotationEntries, componentEntries, SLIDE_TEMPLATES } from '../../packages/editor/src/config/editor-reference'
import { imageDirectiveInsertion, insertImage, insertLink, insertSlideBreak, insertSlideTemplate, insertSnippet, setHeading, slideTemplateFor, toggleLinePrefix, wrapSelection } from '../../packages/editor/src/utils/editor-commands'
import { deckLanguage } from '../../packages/editor/src/utils/editor-markdown'
import { deckStructure } from '../../packages/editor/src/utils/editor-slides'
import { nextTemplateStop } from '../../packages/editor/src/utils/editor-snippets'

const EXTENSIONS = [EditorState.allowMultipleSelections.of(true), deckLanguage(), deckStructure((key: string) => key)]

/** A view on `text`, whose first `|` gives the cursor, unless `anchor` does. */
function viewOn(text: string, anchor?: number) {
  const view = {
    state: EditorState.create({ doc: anchor === undefined ? text.replace('|', '') : text, selection: { anchor: anchor ?? text.indexOf('|') }, extensions: EXTENSIONS }),
    dispatched: 0,
    /** The text that the last change brings on screen, whole or by its start. */
    shown: '',
    /** Whether the last change brings the caret on screen. */
    scrolled: false,
    dispatch(change: TransactionSpec) {
      const { state, effects, scrollIntoView } = view.state.update(change)
      const range = effects.map(({ value }) => value?.range).find(Boolean)
      view.state = state
      view.shown = range?.head === range?.from ? state.sliceDoc(range?.from ?? 0, range?.to ?? 0) : ''
      view.scrolled = scrollIntoView
      view.dispatched++
    },
    focus() {},
  }
  return view
}

const NOTES = '::Notes\n${Texte}\n::'
const HEADINGS = '---\nsyntax: { split: heading }\n---\n\n'
const parserOf = (text: string) => parserIdFor(splitFrontmatter(text).data)

describe('a block inserted in the text', () => {
  const cases: [string, string, string][] = [
    ['on the empty line under a list', '- a\n- b\n|', '- a\n- b\n\n::Notes\nTexte\n::'],
    ['on the empty line under a quote', '> a\n|', '> a\n\n::Notes\nTexte\n::'],
    ['at the end of a nested item', '- a\n  - b|', '- a\n  - b\n\n::Notes\nTexte\n::'],
    ['on an indented line under an item', '- a\n\n  |', '- a\n\n::Notes\nTexte\n::'],
    ['in the middle of a list of two levels', '- a\n    - b|\n    - c\n- d', '- a\n    - b\n    - c\n\n::Notes\nTexte\n::\n- d'],
    ['in the middle of an indented list under a paragraph', 'Avant\n\n  - a\n    - b|\n    - c', 'Avant\n\n  - a\n    - b\n    - c\n\n::Notes\nTexte\n::'],
    ['in the middle of an indented list inside a block', '::Column\n  - a\n    - b|\n    - c\n::', '::Column\n  - a\n    - b\n    - c\n\n::Notes\nTexte\n::\n::'],
    ['after the head of a block that ends with a list', '::Cards\n---\nitems:\n- a\n---\n|\n  :::Card\n  x\n  :::\n::', '::Cards\n---\nitems:\n- a\n---\n\n::Notes\nTexte\n::\n  :::Card\n  x\n  :::\n::'],
    ['under a heading that ends a list', '- a\n## B|\n\n  - c\n  - d', '- a\n## B\n\n::Notes\nTexte\n::\n\n  - c\n  - d'],
    ['at the end of an item that holds a list', '- a|\n  - b\n\n    suite\n\nAprès', '- a\n  - b\n\n    suite\n\n::Notes\nTexte\n::\n\nAprès'],
    ['on the empty line of a nested list', '- a\n  - b\n|\n  - c', '- a\n  - b\n\n  - c\n\n::Notes\nTexte\n::'],
    ['between two items', '- a|\n- b', '- a\n\n::Notes\nTexte\n::\n- b'],
    ['between a paragraph and indented code', 'Avant|\n\n    code', 'Avant\n\n::Notes\nTexte\n::\n\n    code'],
    ['at the end of an item inside a block', '::::Columns\n  :::Column\n  - a\n    - b|\n  :::\n::::', '::::Columns\n  :::Column\n  - a\n    - b\n\n  ::Notes\n  Texte\n  ::\n  :::\n::::'],
    ['right under the line that opens a block', ':::Column\n|\n:::', ':::Column\n::Notes\nTexte\n::\n:::'],
    ['in the middle of a line', 'Avant |après', 'Avant \n\n::Notes\nTexte\n::\n\naprès'],
    ['in the middle of an annotation', '# A\n:layout{align="|bottom"}\n\nAprès', '# A\n:layout{align="bottom"}\n\n::Notes\nTexte\n::\n\nAprès'],
    ['before an annotation', '# A\n\n|:layout{align="bottom"}', '# A\n\n::Notes\nTexte\n::\n\n:layout{align="bottom"}'],
    ['at the start of a line', 'Avant\n\n|Après', 'Avant\n\n::Notes\nTexte\n::\n\nAprès'],
    ['at the start of an indented line', '::Column\n- a\n\n|  suite\n::', '::Column\n- a\n\n  suite\n\n::Notes\nTexte\n::\n::'],
    ['in the indent of a line', 'A\n\n | B', 'A\n\n::Notes\nTexte\n::\n\n  B'],
    ['at the first word of a component of a list', '- a\n\n  ::Quote{author="A"}\n  |B\n  ::', '- a\n\n  ::Quote{author="A"}\n  ::Notes\n  Texte\n  ::\n\n  B\n  ::'],
    ['in a text whose slide ends right under it', '# A\n\nSu|jet\n---\n\n### B', '# A\n\nSu\n\n::Notes\nTexte\n::\n\njet\n---\n\n### B'],
    ['in the frontmatter', '---\ntitle: |A\n---\n\n# A\nSujet', '---\ntitle: A\n---\n\n# A\n\n::Notes\nTexte\n::\nSujet'],
    ['before a title', `${HEADINGS}# A\n\n|## B`, `${HEADINGS}# A\n\n## B\n\n::Notes\nTexte\n::`],
    ['on the line that opens a slide', 'A\n\n-|--\n\nB', 'A\n\n::Notes\nTexte\n::\n\n---\n\nB'],
    ['on the line that opens the first slide', '---\ntitle: A\n---\n\n-|--\n\n# A', '---\ntitle: A\n---\n\n---\n\n# A\n\n::Notes\nTexte\n::'],
    ['in a first slide still empty', '---\ntitle: A\n---\n\n---\n\n|\n\n---\n\n# A', '---\ntitle: A\n---\n\n---\n\n::Notes\nTexte\n::\n\n---\n\n# A'],
    ['on the line that opens a slide still empty', '# A\n\n|---\n', '# A\n\n---\n\n::Notes\nTexte\n::\n'],
    ['on the line that opens a slide of a deck that its headings cut', `${HEADINGS}## A\n\n-|--\n\nB`, `${HEADINGS}## A\n\n---\n\n::Notes\nTexte\n::\n\nB`],
    ['in the author of a quote inside a column', '::::Columns\n:::Column\n::Quote{author="|"}\nA\n::\n:::\n::::\nB', '::::Columns\n:::Column\n::Quote{author=""}\nA\n::\n:::\n::::\n\n::Notes\nTexte\n::\nB'],
    ['in the author of a quote left open', '::Quote{author="|"}\nA', '::Quote{author=""}\n\n::Notes\nTexte\n::\nA'],
  ]
  it.each(cases)('%s stands apart from the text around it', (_place, text, expected) => {
    const view = viewOn(text)
    insertSnippet(view as unknown as EditorView, NOTES)
    expect(view.state.doc.toString()).toBe(expected)
    const { from, to } = view.state.selection.main
    expect(view.state.sliceDoc(from, to)).toBe('Texte')
    expect(view.dispatched).toBe(1)
  })

  it('takes the place of the whole text when all of it is selected, but for the frontmatter', () => {
    const view = viewOn('---\ntitle: A\n---\n\n# A\n\nSujet', 0)
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } })
    insertSnippet(view as unknown as EditorView, NOTES)
    expect(view.state.doc.toString()).toBe('---\ntitle: A\n---\n\n::Notes\nTexte\n::')
  })

  it('keeps no one waiting on a very long word, such as an image written in the text', () => {
    const view = viewOn(`Une vue| ![](data:image/png;base64,${'a'.repeat(100_000)})`)
    const start = performance.now()
    insertSnippet(view as unknown as EditorView, NOTES)
    expect(performance.now() - start).toBeLessThan(1000)
  })

  it('keeps the next field of its snippet under Tab', () => {
    const view = viewOn('- a\n  - b|')
    insertSnippet(view as unknown as EditorView, '::Quote{author="${Auteur}"}\n${Citation}\n::')
    expect(hasNextSnippetField(view.state)).toBe(true)
  })

  it('stands apart in the same way when it is an image', () => {
    const view = viewOn('- a\n  - b\n  |')
    view.dispatch(imageDirectiveInsertion(view.state, view.state.selection.main.head, '/media/a.png'))
    expect(view.state.doc.toString()).toBe('- a\n  - b\n\n::Image{src="/media/a.png" alt=""}\n::\n')
  })

  // What a block or an annotation leaves whole, among a paragraph and a list that it may cut.
  const WHOLE = ['# Un', ':layout{align="bottom"}', ':pretitle{text="{1} sur 2"}', '[lien](/a){.b}', '**gras**', '~~barré~~', '~rayé ici~', 'https://a.fr/b', 'ana@a.fr', '![image](/a.png)', '`code`', ':i{name="ri:home-line"}', '---', '### Deux', '> citation\n> suite', '| a | b |\n|---|---|\n| 1 | 2 |', '::Quote{author="Ana"}\n---\ntone: info\n---\n', '```js\ncode()\n\nsuite()\n```', '<div>\nhtml\n</div>']
  const [title, layout, pretitle, link, bold, struck, struckOnce, address, mail, image, code, icon, separator, second, quote, table, component, fence, html] = WHOLE
  const DECK = `${title}\n\n${layout}\n${pretitle}\n\nmots ${link} et ${bold} ou ${struck} ou ${struckOnce} et ${address} ou ${mail} puis ${image} ou ${code} et ${icon} fin\n\n${separator}\n\n${second}\n\n${quote}\n\n- un\n- deux\n\n${table}\n\n${component}mots\n::\n\n${fence}\n\n${html}\n`
  it.each([
    ['its separators', '---\ntitle: A\n---\n\n'],
    ['its headings', HEADINGS],
  ])('goes, from every place of a deck cut by %s, in the slide that the preview shows, and breaks nothing', (_cut, frontmatter) => {
    const deck = frontmatter + DECK
    const ranges = slideRanges(deck, parserOf(deck))
    for (let at = 0; at <= deck.length; at++) {
      const place = `${deck.slice(0, at)}|${deck.slice(at)}`
      const shown = slideAtLine(ranges, deck.slice(0, at).split('\n').length)
      for (const insert of [
        (view: EditorView) => insertSnippet(view, '::Notes\n${ICI}\n::'),
        (view: EditorView) => insertSnippet(view, ':subtitle{text="${ICI}"}'),
        (view: EditorView) => insertImage(view, 'ICI'),
        (view: EditorView) => view.dispatch(imageDirectiveInsertion(view.state, at, '/ICI')),
      ]) {
        const view = viewOn(deck, at)
        insert(view as unknown as EditorView)
        const text = view.state.doc.toString()
        const slides = splitSlides(text, parserOf(text))
        expect(slides, place).toHaveLength(ranges.length)
        expect(slides.find(slide => slide.text.includes('ICI')), place).toMatchObject({ h: Math.max(shown.h, 0), v: shown.v })
        expect(WHOLE.filter(part => !text.includes(part)), place).toEqual([])
      }
    }
  })
})

describe('a button that writes at the caret', () => {
  it.each<[string, (view: EditorView) => void]>([
    ['bold', view => wrapSelection(view, '**', 'texte')],
    ['a heading', view => setHeading(view, 2)],
    ['a list', view => toggleLinePrefix(view, '- ')],
    ['a link', view => insertLink(view, 'texte')],
    ['an icon', view => insertSnippet(view, ':i{name="${ri:star-line}"}')],
    ['an image by its address', view => insertImage(view, 'Description')],
  ])('brings what it writes on screen: %s', (_written, press) => {
    const view = viewOn('|')
    press(view as unknown as EditorView)
    expect(view.scrolled).toBe(true)
  })
})

describe('a directive of one line', () => {
  const cases: [string, string, string, string][] = [
    ['an icon', 'at the cursor', '- a |', '- a :i{name="Texte"}'],
    ['an icon', 'before the title of the first slide, from the frontmatter', '|---\ntitle: A\n---\n\n# A', '---\ntitle: A\n---\n\n# :i{name="Texte"}A'],
    ['an annotation', 'under the title of the slide, from a text', '# A\nSujet|', '# A\n\n:subtitle{text="Texte"}\n\nSujet'],
    ['an annotation', 'under the title of the first slide, from the frontmatter', '|---\ntitle: A\n---\n\n# A', '---\ntitle: A\n---\n\n# A\n\n:subtitle{text="Texte"}'],
    ['an annotation', 'under an underlined title', 'A\n===\n\nSujet|', 'A\n===\n\n:subtitle{text="Texte"}\n\nSujet'],
    ['an annotation', 'under an empty heading that opens the slide', `${HEADINGS}## A\n\n## \n\nSujet|`, `${HEADINGS}## A\n\n## \n\n:subtitle{text="Texte"}\n\nSujet`],
    ['an annotation', 'in a slide still empty, where the cursor is', '# A\n\n---\n\n|\n\n---\n\n### C', '# A\n\n---\n\n:subtitle{text="Texte"}\n\n---\n\n### C'],
    ['an annotation', 'in a slide still empty of a deck that its headings cut, apart from the line that opens the next one', `${HEADINGS}# A\n\n## B\n\n---\n|\n---\n\nC`, `${HEADINGS}# A\n\n## B\n\n---\n\n:subtitle{text="Texte"}\n\n---\n\nC`],
    ['an annotation', 'in the slide that the preview shows, from the line that opens the next one', '# A\n\nSujet\n\n---|\n\n### B', '# A\n\n:subtitle{text="Texte"}\n\nSujet\n\n---\n\n### B'],
    ['an annotation', 'in a slide still empty, from the line that opens it', '# A\n\n|---\n', '# A\n\n---\n\n:subtitle{text="Texte"}\n'],
    ['an annotation', 'in an empty text', '|', ':subtitle{text="Texte"}'],
    ['an annotation', 'before the text of a slide without a title, whose code holds a #', 'Sujet\n\n```bash\n# a|\n```', ':subtitle{text="Texte"}\n\nSujet\n\n```bash\n# a\n```'],
  ]
  it.each(cases)('%s goes %s', (kind, _place, text, expected) => {
    const view = viewOn(text)
    insertSnippet(view as unknown as EditorView, kind === 'an icon' ? ':i{name="${Texte}"}' : ':subtitle{text="${Texte}"}')
    expect(view.state.doc.toString()).toBe(expected)
  })
})

it('an image by its address takes the place of the selected text, which becomes its description', () => {
  const view = viewOn('Voir |la photo ici')
  view.dispatch({ selection: { anchor: 5, head: 13 } })
  insertImage(view as unknown as EditorView, 'Description')
  expect(view.state.doc.toString()).toBe('Voir ![la photo](https://) ici')
})

describe('a new slide', () => {
  const NEW = '---\n\n### Titre\n\nTexte'
  const cases: [string, string, string][] = [
    ['in the frontmatter', '---\ntitle: A|\n---\n\n# A\n\nSujet\n', `---\ntitle: A\n---\n\n# A\n\nSujet\n\n${NEW}\n`],
    ['on a title with a text below', '# A|\n\nSujet\n\n---\n\n### B', `# A\n\nSujet\n\n${NEW}\n\n---\n\n### B`],
    ['on the separator below it', '# A\n\n---|\n\n### B', `# A\n\n${NEW}\n\n---\n\n### B`],
    ['in a block', '::Quote\nA|\n::\n\nSuite\n\n---\n\n### B', `::Quote\nA\n::\n\nSuite\n\n${NEW}\n\n---\n\n### B`],
    ['on a slide that has vertical slides', '# A|\n\n----\n\n### A2\n\n---\n\n### B', `# A\n\n----\n\n### A2\n\n${NEW}\n\n---\n\n### B`],
    ['in a nested item of the last slide', '# A\n\n---\n\n- a\n  - b|\n  - c', `# A\n\n---\n\n- a\n  - b\n  - c\n\n${NEW}`],
    ['in a deck that its headings cut', '---\nsyntax: { split: heading }\n---\n\n## A|\n\nTexte\n\n### A2\n\n## B', `---\nsyntax: { split: heading }\n---\n\n## A\n\nTexte\n\n### A2\n\n${NEW}\n\n## B`],
    ['in an empty text', '|', `\n\n${NEW}`],
  ]
  it.each(cases)('with the caret %s, comes after the whole slide', (_place, text, expected) => {
    const view = viewOn(text)
    insertSlideTemplate(view as unknown as EditorView, '---\n\n### ${Titre}\n\n${Texte}')
    expect(view.state.doc.toString()).toBe(expected)
    const { from, to } = view.state.selection.main
    expect(view.state.sliceDoc(from, to)).toBe('Titre')
    expect(view.shown).toBe(NEW)
  })

  it.each([
    ['the title slide', '# A|\n\nSujet\n\n---\n\n### B', '# A\n\nSujet\n\n---\n\n|\n\n---\n\n### B', '---\n\n'],
    ['the title slide of a deck that its headings cut', `${HEADINGS}# A|\n\nSujet\n\n## B`, `${HEADINGS}# A\n\nSujet\n\n## |\n\n## B`, '## '],
  ])('after %s, takes the caret when it is empty, and comes on screen', (_place, text, expected, shown) => {
    const view = viewOn(text)
    insertSlideBreak(view as unknown as EditorView)
    const { head } = view.state.selection.main
    expect(`${view.state.sliceDoc(0, head)}|${view.state.sliceDoc(head)}`).toBe(expected)
    expect(view.shown).toBe(shown)
  })

  const filled = (text: string) => splitSlides(text, parserOf(text)).filter(slide => slide.text.trim())
  /** Writes what a choice of the « Diapositive » menu writes on `text`, whose `|` gives the cursor; an empty slide then takes a word. */
  function add(choice: string, text: string): string {
    const view = viewOn(text)
    const template = SLIDE_TEMPLATES.find(({ key }) => key === choice)
    if (template) {
      insertSlideTemplate(view as unknown as EditorView, slideTemplateFor(template.snippet.fr!, parserOf(view.state.doc.toString()), template.section))
    }
    else {
      insertSlideBreak(view as unknown as EditorView)
      view.dispatch(view.state.replaceSelection('Neuf'))
    }
    return view.state.doc.toString()
  }

  it.each([
    ['cut by `---`', '---\ntitle: A\n---\n\n# A\n\nSujet\n\n---\n\n### B\n\n- b\n\n----\n\n### B2\n\n---\n\nC\n'],
    ['cut by `---`, without a blank line', '---\ntitle: A\n---\n# A\nSujet\n---\n### B\n- b\n---\nC'],
    ['cut by its headings', `${HEADINGS}# A\n\nSujet\n\n---\n\nSuite\n\n## B\n\nTexte\n\n### B2\n\n---\n\nC\n`],
    ['cut by its headings, without a title', `${HEADINGS}## B\n\nTexte\n\n---\n\nC\n\n---\n\nD\n`],
    ['cut by its headings, without a blank line', `${HEADINGS}# A\n## B\n- b\n---\n::Notes\nTexte\n::\n---\nC\n## D\nTitre\n---\n- d`],
    ['cut by its headings, without a slide', HEADINGS],
  ])('of any kind stands alone after the slide under the caret in a deck %s', (_kind, deck) => {
    const before = filled(deck)
    const lines = deck.split('\n')
    for (const [index, line] of lines.entries()) {
      const { h } = before.findLast(slide => slide.startLine <= index + 1) ?? { h: 0 }
      const place = before.filter(slide => slide.h <= h).length
      for (const choice of ['empty', ...SLIDE_TEMPLATES.map(({ key }) => key)]) {
        const after = filled(add(choice, lines.with(index, `|${line}`).join('\n'))).map(slide => slide.text.trim())
        const [own] = after.splice(place, 1)
        expect(after, `${choice}, line ${index + 1}`).toEqual(before.map(slide => slide.text.trim()))
        if (choice === 'empty')
          expect(own, `line ${index + 1}`).toMatch(/^(?:(?:---|##)\s+)?Neuf$/)
      }
    }
  })

  it.each([
    ['cover', 'the first slide', '|', '# Titre'],
    ['cover', 'a slide after the title', '# A|', '## Titre'],
    ['cover', 'a slide above one that a `---` opens', '## B|\n\n---\n\nC', '## Titre'],
    ['quote', 'a slide after another', '# A\n\n## B|', '---\n\n::Quote'],
    ['quote', 'a slide after the title', '# A|', '## \n\n::Quote'],
  ])('from the template « %s », as %s of a deck that its headings cut, opens with the line that cuts there', (choice, _place, text, opening) => {
    expect(filled(add(choice, HEADINGS + text)).some(slide => slide.text.startsWith(opening))).toBe(true)
  })
})

describe('the Tab key in a template', () => {
  afterEach(() => resetDeckComponents())

  /** Types a word letter by letter in each text of what `insert` writes, with Tab after each one; gives the texts met and the view. */
  function fill(insert: (view: EditorView) => void) {
    const view = viewOn('# A|')
    const editor = view as unknown as EditorView
    insert(editor)
    const texts: string[] = []
    do {
      const { from, to } = view.state.selection.main
      texts.push(view.state.sliceDoc(from, to))
      for (const letter of `<${texts.length}>`)
        view.dispatch(view.state.replaceSelection(letter))
      nextTemplateStop(editor)
    } while (hasNextSnippetField(view.state))
    return { view, texts }
  }

  it.each(['fr', 'en'] as const)('goes through its texts one at a time, then to its end, in %s', (lang) => {
    registerDeckComponents([...SCHEMA_COMPONENTS, ...STORYBOOK_COMPONENTS, ...CHART_COMPONENTS])
    const inserts: [string, string, (view: EditorView) => void][] = [
      ...SLIDE_TEMPLATES.map(({ key, snippet }): typeof inserts[number] => [key, snippet[lang]!, view => insertSlideTemplate(view, snippet[lang]!)]),
      ...[...componentEntries(lang), ...annotationEntries(lang)].map(({ label, snippet }): typeof inserts[number] => [label, snippet, view => insertSnippet(view, snippet)]),
    ]
    for (const [name, template, insert] of inserts) {
      const { view, texts } = fill(insert)
      const text = view.state.doc.toString()
      expect(texts, name).toHaveLength(template.split('${').length - 1)
      expect(text.match(/<\d+>/g)!.map(word => Number(word.slice(1, -1))).sort((a, b) => a - b), name).toEqual(texts.map((_, index) => index + 1))
      if (texts.length > 1)
        expect(view.state.selection.main, name).toMatchObject({ from: text.length, to: text.length })
    }
  })

  it('leaves a template once a block is inserted in one of its texts', () => {
    const view = viewOn('# A|')
    const editor = view as unknown as EditorView
    insertSlideTemplate(editor, '---\n\n### ${Titre}\n\n- ${Point}')
    nextTemplateStop(editor)
    expect(hasPrevSnippetField(view.state)).toBe(true)
    insertSnippet(editor, NOTES)
    expect([hasPrevSnippetField(view.state), hasNextSnippetField(view.state)]).toEqual([false, false])
  })

  it('leaves whole what the last choice of the menu wrote, but for its selected text', () => {
    registerDeckComponents([...SCHEMA_COMPONENTS, ...STORYBOOK_COMPONENTS, ...CHART_COMPONENTS])
    for (const { label, snippet } of [...componentEntries('fr'), ...annotationEntries('fr')]) {
      const view = viewOn('# A|')
      const editor = view as unknown as EditorView
      insertSnippet(editor, snippet)
      const { doc, selection: { main } } = view.state
      insertSnippet(editor, NOTES)
      const lines = view.state.doc.toString().split('\n')
      const lost = doc.toString().split('\n').filter(line => !lines.includes(line))
      expect(lost.filter(line => line.replace(/^- /, '') !== doc.sliceString(main.from, main.to)), label).toEqual([])
    }
  })

  it('leaves the description of an image after the words the slide shows', () => {
    const { snippet } = SLIDE_TEMPLATES.find(({ key }) => key === 'mediaText')!
    expect(fill(view => insertSlideTemplate(view, snippet.fr!)).texts).toEqual(['Titre de la diapo', 'Le parcours d\'inscription passe de six à trois écrans.', 'Description de l\'image'])
  })
})
