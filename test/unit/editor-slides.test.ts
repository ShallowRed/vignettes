import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { deckStructure, foldSummary, yamlLines } from '../../packages/editor/src/utils/editor-slides'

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

describe('the lines of YAML', () => {
  it('holds the end of the frontmatter and the lines inside the heads', () => {
    const text = ['---', 'title: T', '---', '', '::Chart', '---', 'alt: Ventes', 'title: Risques', '---', '::', '', '::Note', '---', 'tone: info'].join('\n')
    const { frontmatterEnd, headLines } = yamlLines(text, 14)
    expect(frontmatterEnd).toBe(3)
    expect([...headLines]).toEqual([7, 8, 14])
  })
})
