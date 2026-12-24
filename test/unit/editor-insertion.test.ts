/* eslint-disable no-template-curly-in-string -- `${…}` is the snippet placeholder syntax */
import type { TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { hasNextSnippetField } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { imageDirectiveInsertion, insertSlideTemplate, insertSnippet } from '../../packages/editor/src/utils/editor-commands'

/** A view on `text`, whose `|` gives the cursor. */
function viewOn(text: string) {
  return {
    state: EditorState.create({ doc: text.replace('|', ''), selection: { anchor: text.indexOf('|') } }),
    dispatched: 0,
    dispatch(change: TransactionSpec) {
      this.state = this.state.update(change).state
      this.dispatched++
    },
    focus() {},
  }
}

const NOTES = '::Notes\n${Texte}\n::'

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
    ['at the start of a line', 'Avant\n\n|Après', 'Avant\n\n::Notes\nTexte\n::\n\nAprès'],
    ['in the frontmatter', '---\ntitle: |A\n---\n\n# A', '---\ntitle: A\n---\n\n::Notes\nTexte\n::\n\n# A'],
  ]
  it.each(cases)('%s stands apart from the text around it', (_place, text, expected) => {
    const view = viewOn(text)
    insertSnippet(view as unknown as EditorView, NOTES)
    expect(view.state.doc.toString()).toBe(expected)
    const { from, to } = view.state.selection.main
    expect(view.state.sliceDoc(from, to)).toBe('Texte')
    expect(view.dispatched).toBe(1)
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
})

it('a directive of one line stays at the cursor, and leaves the frontmatter', () => {
  const inText = viewOn('- a |')
  insertSnippet(inText as unknown as EditorView, ':i{name="${ri:home-line}"}')
  expect(inText.state.doc.toString()).toBe('- a :i{name="ri:home-line"}')
  const inFrontmatter = viewOn('|---\ntitle: A\n---\n\n# A')
  insertSnippet(inFrontmatter as unknown as EditorView, ':subtitle{text="${Texte}"}')
  expect(inFrontmatter.state.doc.toString()).toBe('---\ntitle: A\n---\n\n:subtitle{text="Texte"}\n\n# A')
})

it('a slide inserted from a nested item starts at the margin', () => {
  const view = viewOn('- a\n  - b|')
  insertSlideTemplate(view as unknown as EditorView, '---\n\n## ${Titre}\n\n${Texte}')
  expect(view.state.doc.toString()).toBe('- a\n  - b\n\n---\n\n## Titre\n\nTexte')
})
