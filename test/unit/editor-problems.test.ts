import { EditorState } from '@codemirror/state'
import { registerDeckExtension, resetDeckExtensions } from '@vignettes/core/deck'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { frontmatterProblems } from '../../packages/editor/src/utils/editor-frontmatter'
import { placeProblems } from '../../packages/editor/src/utils/editor-problems'

describe('placeProblems', () => {
  it('marks the written name, and leaves out a line beyond the end of the text', () => {
    const state = EditorState.create({ doc: 'a\n::Callout\nlast' })
    const problems = placeProblems(state, [
      { line: 2, column: 0, length: 9, severity: 'warning', message: 'unknown' },
      { line: 9, column: 0, length: 4, severity: 'warning', message: 'beyond' },
    ])
    expect(problems.map(({ from, to }) => state.sliceDoc(from, to))).toEqual(['::Callout'])
  })
})

describe('frontmatterProblems', () => {
  beforeAll(() => registerDeckExtension(STORYBOOK_EXTENSION))
  afterAll(() => resetDeckExtensions())

  it('marks a storybook address the deck refuses', () => {
    const state = EditorState.create({ doc: '---\ntitle: T\nstorybook: javascript:alert(1)\n---\n# T' })
    const problems = frontmatterProblems(state, key => key)
    expect(problems.map(({ from, to, message }) => [state.sliceDoc(from, to), message])).toEqual([
      ['javascript:alert(1)', 'editor.diagnostics.refusedUrl'],
    ])
  })

  it('takes the storybook key of the extension as a known key', () => {
    const state = EditorState.create({ doc: '---\ntitle: T\nstorybook: https://sb.example\n---\n# T' })
    expect(frontmatterProblems(state, key => key)).toEqual([])
  })

  it('marks a reveal option the deck does not pass to Reveal', () => {
    const state = EditorState.create({ doc: '---\ntitle: T\nreveal:\n  backgroundTransition: fade\n  dependencies: []\n---\n# T' })
    const problems = frontmatterProblems(state, key => key)
    expect(problems.map(({ from, to, severity }) => [state.sliceDoc(from, to), severity])).toEqual([['dependencies', 'info']])
  })

  it('gives a line and a short text to the problems the editor lists', () => {
    const doc = '---\ntitle: T\ntheme: inconnu\nstorybook: http://sb.example\nreveal:\n  width: large\n---\n# T'
    const state = EditorState.create({ doc })
    const problems = frontmatterProblems(state, (key: string, params?: unknown) => params ? `${key} ${JSON.stringify(params)}` : key)
    expect(problems.map(({ from, to, severity, short }) => [state.sliceDoc(from, to), severity, short?.split(' ')[0]])).toEqual([
      ['inconnu', 'warning', 'editor.frontmatter.unknownThemeShort'],
      ['http://sb.example', 'warning', 'editor.diagnostics.refusedEmbedShort'],
      ['large', 'error', 'editor.frontmatter.invalidValueShort'],
    ])
    expect(problems[2]!.message).toBe('editor.frontmatter.expected.number')
  })

  it('marks a theme published with other theme packages than the studio', () => {
    const state = EditorState.create({ doc: '---\ntitle: T\ntheme: dsfr\n---\n# T' })
    const problems = frontmatterProblems(state, key => key, ['dsfr'])
    expect(problems.map(({ from, to, short }) => [state.sliceDoc(from, to), short])).toEqual([['dsfr', 'editor.frontmatter.themeVersionGapShort']])
  })

  it.each(['Revue de sprint : bilan', '*Ventes*'])('asks to quote the value %s', (value) => {
    const state = EditorState.create({ doc: `---\ntitle: ${value}\n---\n# T` })
    const problems = frontmatterProblems(state, (key: string, params?: unknown) => params ? `${key} ${JSON.stringify(params)}` : key)
    expect(problems.map(({ message, short }) => [message, short])).toEqual([
      [`editor.frontmatter.quoteValue {"line":"title: \\"${value}\\""}`, 'editor.frontmatter.quoteValueShort {"line":2}'],
    ])
  })

  it('marks the line where the YAML stops', () => {
    const state = EditorState.create({ doc: '---\ntitle: T\nlist: [a, b\nlang: fr\n---\n# T' })
    const problems = frontmatterProblems(state, (key: string, params?: unknown) => params ? `${key} ${JSON.stringify(params)}` : key)
    expect(problems.map(({ from, to, message, short }) => [state.sliceDoc(from, to), message, short])).toEqual([
      ['lang: fr', 'editor.frontmatter.invalidYaml', 'editor.frontmatter.invalidYamlShort {"line":4}'],
    ])
  })

  it('asks to quote an alias, which the deck refuses', () => {
    const state = EditorState.create({ doc: '---\nlogo: &l a.png\nicon: *l\n---\n# T' })
    const problems = frontmatterProblems(state, (key: string, params?: unknown) => params ? `${key} ${JSON.stringify(params)}` : key)
    expect(problems.map(({ from, to, short }) => [state.sliceDoc(from, to), short])).toEqual([['icon: *l', 'editor.frontmatter.quoteValueShort {"line":3}']])
  })

  it('marks a heading inside a header whose closing line is missing', () => {
    for (const doc of ['---\ntitle: T\ntheme: dsfr\n\n# Titre\n\n---\n## Section', '---\ntitle: T\n\n# Titre\n\nObjectif : réduire les délais\n\n---\n## Section']) {
      const state = EditorState.create({ doc })
      const problems = frontmatterProblems(state, key => key)
      expect(problems.map(({ from, to, message }) => [state.sliceDoc(from, to), message])).toEqual([['# Titre', 'editor.frontmatter.unclosed']])
    }
  })

  it('reads a # line followed by keys as a comment', () => {
    const state = EditorState.create({ doc: '---\n# Réglages\n# de la présentation\ntitle: T\n---\n# Titre' })
    expect(frontmatterProblems(state, key => key)).toEqual([])
  })
})
