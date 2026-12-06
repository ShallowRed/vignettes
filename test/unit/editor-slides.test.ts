import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { deckStructure, foldSummary } from '../../layers/studio/src/utils/editor-slides'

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
