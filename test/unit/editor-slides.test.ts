import type { TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { foldedRanges } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { deckStructure, foldOtherSlides, foldSummary, openOnFirstSlide, yamlLines } from '../../packages/editor/src/utils/editor-slides'

describe('the label of a fold', () => {
  const state = EditorState.create({ doc: ['# T', '---', '## Slide', 'text', '### Point', 'detail'].join('\n'), extensions: deckStructure((key: string) => key) })
  const fold = (from: number, to: number) => foldSummary(state, { from: state.doc.line(from).from, to: state.doc.line(to).to }, 'frontmatter')

  it('names the slide that a separator opens', () => {
    expect(fold(2, 6)).toEqual({ label: 'Slide', lines: 4 })
  })

  it('names nothing for a heading inside a slide', () => {
    expect(fold(3, 6)).toEqual({ label: '', lines: 3 })
  })
})

it('a folded frontmatter takes the blank line below, so that a text typed beside it comes on the first slide', () => {
  const view = {
    state: EditorState.create({ doc: '---\ntitle: A\n---\n\n# A', selection: { anchor: 19 }, extensions: deckStructure((key: string) => key) }),
    dispatch(change: TransactionSpec) {
      this.state = this.state.update(change).state
    },
  }
  foldOtherSlides(view as unknown as EditorView)
  const hidden: string[] = []
  foldedRanges(view.state).between(0, view.state.doc.length, (from, to) => void hidden.push(view.state.sliceDoc(from, to)))
  expect(hidden).toEqual(['\ntitle: A\n---\n'])
})

describe('the opening of a deck', () => {
  /** The text from the caret on. */
  function open(text: string): string {
    const view = {
      state: EditorState.create({ doc: text, extensions: deckStructure((key: string) => key) }),
      dispatch(change: TransactionSpec) {
        this.state = this.state.update(change).state
      },
    }
    openOnFirstSlide(view as unknown as EditorView)
    return view.state.sliceDoc(view.state.selection.main.head)
  }

  const HEADINGS = 'syntax: { split: heading }'
  it.each([
    ['a title', '---\ntitle: A\n---\n\n\n# ', 'A\n\n---\n\n### B'],
    ['no text', '---\ntitle: A\n---\n', ''],
    ['a separator', '---\ntitle: A\n---\n\n---\n\n# ', 'A'],
    ['the headings that cut the deck', `---\n${HEADINGS}\n---\n\n## `, 'A\n\nText\n\n## B'],
  ])('takes the caret to the first slide, below %s', (_start, before, rest) => {
    expect(open(before + rest)).toBe(rest)
  })

  it('takes the caret to the first slide of a deck without frontmatter, or to the end of a frontmatter without a line below it', () => {
    expect(open('# A\n\n---\n\n### B')).toBe('A\n\n---\n\n### B')
    expect(open('---\ntitle: A\n---')).toBe('')
  })
})

describe('the lines of YAML', () => {
  it('holds the end of the frontmatter and the lines inside the heads', () => {
    const text = ['---', 'title: T', '---', '', '::Chart', '---', 'alt: Ventes', 'title: Risques', '---', '::', '', '::Note', '---', 'tone: info'].join('\n')
    const { frontmatterEnd, headLines } = yamlLines(text, 14)
    expect(frontmatterEnd).toBe(3)
    expect([...headLines]).toEqual([7, 8, 14])
  })
})
