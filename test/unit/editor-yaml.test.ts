import type { StateCommand } from '@codemirror/state'
import { insertNewlineAndIndent } from '@codemirror/commands'
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { splitFrontmatter, yamlHeads } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { deckLanguage } from '../../packages/editor/src/utils/editor-markdown'
import { continueYamlList, quoteInYamlValue, yamlTyping } from '../../packages/editor/src/utils/editor-yaml'

/** The state of `text`, whose `|` gives the cursor, and a second one the end of the selection. */
function stateOn(text: string) {
  const [before = '', ...rest] = text.split('|')
  const doc = before + rest.join('')
  const head = before.length + (rest.length > 1 ? rest[0]!.length : 0)
  return EditorState.create({ doc, selection: { anchor: before.length, head }, extensions: [deckLanguage(), yamlTyping()] })
}

/** The text with its cursor as `|`. */
function shown(state: EditorState): string {
  const { head } = state.selection.main
  return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`
}

/** The commands of Enter, in the order of the editor. */
function enter(text: string): string {
  let state = stateOn(text)
  const dispatch: Parameters<StateCommand>[0]['dispatch'] = transaction => state = transaction.state
  for (const command of [continueYamlList, insertNewlineContinueMarkup, insertNewlineAndIndent]) {
    if (command({ state, dispatch }))
      break
  }
  return shown(state)
}

/** Types `typed` one character at a time, as the editor writes it. */
function type(text: string, typed: string): string {
  let state = stateOn(text)
  for (const character of typed) {
    const { from, to } = state.selection.main
    state = state.update(quoteInYamlValue(state, from, to, character) ?? state.replaceSelection(character)).state
  }
  return shown(state)
}

describe('enter in the YAML of a deck', () => {
  it('keeps the indent of the last key of the frontmatter, whose next key stays under the same one', () => {
    const text = enter('---\nbrand:\n  name: DINUM|\n---\n')
    expect(text).toBe('---\nbrand:\n  name: DINUM\n  |\n---\n')
    expect(splitFrontmatter(text.replace('|', 'operator: /logo.svg')).data).toEqual({ brand: { name: 'DINUM', operator: '/logo.svg' } })
  })

  it.each([
    ['opens the next item of a list', '---\ntags:\n  - un|\n---\n', '---\ntags:\n  - un\n  - |\n---\n'],
    ['splits an item at the cursor', '---\ntags:\n  - un| deux\n---\n', '---\ntags:\n  - un\n  - | deux\n---\n'],
    ['ends the list on an empty item', '---\ntags:\n  - un\n  - |\n---\n', '---\ntags:\n  - un\n|\n---\n'],
    ['ends a nested list at the indent of its key', '---\nbrand:\n  ministry:\n    - un\n    - |\n---\n', '---\nbrand:\n  ministry:\n    - un\n  |\n---\n'],
    ['opens the next item in the head of a block', '::Chart\n---\nlabels:\n  - un|\n---\n::', '::Chart\n---\nlabels:\n  - un\n  - |\n---\n::'],
    ['opens the next item in the head of a block written in a list item', '- a\n\n  ::Chart\n  ---\n  labels:\n    - un|\n  ---\n  ::', '- a\n\n  ::Chart\n  ---\n  labels:\n    - un\n    - |\n  ---\n  ::'],
    ['continues the keys of an item in the head of a block', '::Chart\n---\nitems:\n  - label: a|\n---\n::', '::Chart\n---\nitems:\n  - label: a\n    |\n---\n::'],
    ['continues the keys of an item', '---\nlogos:\n  - src: /a.svg|\n---\n', '---\nlogos:\n  - src: /a.svg\n    |\n---\n'],
  ])('%s', (_gesture, text, expected) => {
    expect(enter(text)).toBe(expected)
  })

  it('leaves the lists of the slides to Markdown', () => {
    expect(continueYamlList({ state: stateOn('---\ntitle: A\n---\n\n- un|'), dispatch: () => {} })).toBe(false)
  })
})

describe('a quote typed in a YAML value between the same quotes', () => {
  const head = (value: string) => `::StoryFrame\n---\nlabel: "${value}"\n---\n::`

  it('is escaped in the value, over its placeholder and inside it', () => {
    const text = type(head('|Libellé|'), 'Bouton "OK" vert')
    expect(text).toBe(head('Bouton \\"OK\\" vert|'))
    expect(yamlHeads(text.replace('|', ''))[0]?.attributes[0]?.value).toBe('Bouton "OK" vert')
    expect(type('---\ntitle: "|Titre|"\n---\n', '"Un" titre')).toBe('---\ntitle: "\\"Un\\" titre|"\n---\n')
  })

  it('is an apostrophe in a value between single quotes', () => {
    const text = type('---\ntitle: \'Bilan : |\'\n---\n', 'l\'année d\'essai')
    expect(text).toBe('---\ntitle: \'Bilan : l\'\'année d\'\'essai|\'\n---\n')
    expect(splitFrontmatter(text.replace('|', '')).data).toEqual({ title: 'Bilan : l\'année d\'essai' })
  })

  it.each([
    ['once doubled by the author', 'l\'\'été', 'l\'été'],
    ['twice when typed three times', 'l\'\'\'été', 'l\'\'été'],
  ])('is an apostrophe %s', (_case, typed, title) => {
    expect(splitFrontmatter(type('---\ntitle: \'|\'\n---\n', typed).replace('|', '')).data).toEqual({ title })
  })

  it('is a new apostrophe where the cursor comes back after a doubled one', () => {
    let state = stateOn('---\ntitle: \'|\'\n---\n')
    const typeApostrophe = () => state = state.update(quoteInYamlValue(state, state.selection.main.head, state.selection.main.head, '\'')!).state
    typeApostrophe()
    const { head } = state.selection.main
    state = state.update({ selection: { anchor: 0 } }).state
    state = state.update({ selection: { anchor: head } }).state
    typeApostrophe()
    expect(shown(state)).toBe('---\ntitle: \'\'\'\'\'|\'\n---\n')
  })

  it.each(['Choix ("oui")', 'Modèle d\'"avance"', 'Écran 27" plat'])('keeps %s readable between double quotes', (title) => {
    const text = type('---\ntitle: "|Titre|"\n---\n', title)
    expect(splitFrontmatter(text.replace('|', '')).data).toEqual({ title })
  })

  it.each([
    ['before a comment', 'title: "Un| mot" # à revoir', 'title: "Un\\"| mot" # à revoir'],
    ['under a key between quotes', '"title": "Un| mot"', '"title": "Un\\"| mot"'],
    ['under an accented key', 'clé: "Un| mot"', 'clé: "Un\\"| mot"'],
    ['between braces', 'brand: { operator: "/a.svg", operatorAlt: "Un| mot" }', 'brand: { operator: "/a.svg", operatorAlt: "Un\\"| mot" }'],
    ['in a list between brackets', 'tags: [\'l|été\', \'b\']', 'tags: [\'l\'\'|été\', \'b\']'],
    ['in a list over several lines', 'tags: [\n  "Un| mot",\n  "b"\n]', 'tags: [\n  "Un\\"| mot",\n  "b"\n]'],
    ['when another line holds an error', 'tags: [\ntitle: "Un| mot"', 'tags: [\ntitle: "Un\\"| mot"'],
  ])('is escaped %s', (_place, text, expected) => {
    expect(type(`---\n${text}\n---\n`, text.includes('\'') ? '\'' : '"')).toBe(`---\n${expected}\n---\n`)
  })

  it('leaves the escape that the author writes', () => {
    expect(type(head('Bouton | vert'), '\\"OK\\"')).toBe(head('Bouton \\"OK\\"| vert'))
  })

  it.each([
    ['in a value without quotes', '---\ntitle: |\n---\n'],
    ['in a value whose closing quote is missing', '---\ntitle: "Un|\n---\n'],
    ['in the lines of a text block', '---\ndescription: >\n  label: "Un| mot"\n---\n'],
    ['in the text of a slide', '---\ntitle: A\n---\n\nlabel: "Un| mot"'],
  ])('is written as typed %s', (_place, text) => {
    expect(type(text, '"')).toBe(text.replace('|', '"|'))
  })
})
