import { toggleComment } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { frontmatterLineCount } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { deckLanguage } from '../../packages/editor/src/utils/editor-markdown'

const parser = deckLanguage().language.parser

function nodes(lines: string[]): string[] {
  const text = lines.join('\n')
  const found: string[] = []
  parser.parse(text).iterate({
    enter: (node) => {
      if (node.type.isTop || node.name === 'Body')
        return
      found.push(`${node.name} ${text.slice(node.from, node.to).split('\n')[0]}`)
    },
  })
  return found
}

describe('the markdown of the deck pane', () => {
  it('reads the lines of the blocks and the YAML head of a chart without a setext heading', () => {
    const found = nodes([
      ':subtitle{text="Couplages"}',
      '::::Columns',
      ':::Column',
      '::Chart',
      '---',
      'alt: Couplages par module',
      'title: Risques',
      '---',
      '::',
      ':::',
      '::::',
    ])
    expect(found).toEqual([
      'Paragraph :subtitle{text="Couplages"}',
      'MdcBlockLine ::::Columns',
      'MdcBlockLine :::Column',
      'MdcBlockLine ::Chart',
      'MdcYamlHead ---',
      'MdcYamlEdge ---',
      'MdcYamlEdge ---',
      'MdcBlockLine ::',
      'MdcBlockLine :::',
      'MdcBlockLine ::::',
    ])
  })

  it('reads the head of a block written under a list item up to its closing line, at the indent of the block', () => {
    const found = nodes(['- Point', '', '  ::Chart', '  ---', '  alt: Ventes', '  ---', '  ::'])
    expect(found.filter(node => node.startsWith('Mdc'))).toEqual(['MdcBlockLine ::Chart', 'MdcYamlHead ---', 'MdcYamlEdge ---', 'MdcYamlEdge ---', 'MdcBlockLine ::'])
  })

  it('reads the head of a block written under a list item, left open, up to the end of the text, as the core does', () => {
    const found = nodes(['- Point', '', '  ::Chart', '  ---', '  alt: Ventes', '', 'Paragraphe'])
    expect(found.filter(node => node.startsWith('Mdc'))).toEqual(['MdcBlockLine ::Chart', 'MdcYamlHead ---', 'MdcYamlEdge ---'])
    expect(found).not.toContain('Paragraph Paragraphe')
  })

  it('reads a block indented by four spaces as a block, as the core does', () => {
    const found = nodes(['    ::Chart', '    ---', '    alt: Ventes', '    ---', '    ::'])
    expect(found).toEqual(['MdcBlockLine ::Chart', 'MdcYamlHead ---', 'MdcYamlEdge ---', 'MdcYamlEdge ---', 'MdcBlockLine ::'])
  })

  it.each(['- ::Badge', '> ::Note'])('reads the dashes after %s as a thematic break, as the core reads no block there', (first) => {
    const found = nodes([first, '---', '', '# Titre suivant'])
    expect(found.filter(node => node.startsWith('Mdc'))).toEqual([])
    expect(found).toContain('HorizontalRule ---')
    expect(found).toContain('ATXHeading1 # Titre suivant')
  })

  it('reads a head left open up to the end of the text', () => {
    expect(nodes(['::Chart', '---', 'alt: Ventes']).filter(node => node.startsWith('Mdc'))).toEqual(['MdcBlockLine ::Chart', 'MdcYamlHead ---', 'MdcYamlEdge ---'])
  })

  it('keeps a setext heading and a thematic break outside the blocks', () => {
    const found = nodes(['Titre', '---', '', 'Texte', '', '***'])
    expect(found).toContain('SetextHeading2 Titre')
    expect(found).toContain('HorizontalRule ***')
  })

  it('reads the dashes after a block without a head as a thematic break', () => {
    expect(nodes(['::Note', 'Texte', '::', '', '---'])).toContain('HorizontalRule ---')
  })

  /** The lines of the frontmatter that the pane reads, its `---` lines included; 0 without one. */
  function frontmatterLines(text: string): number {
    let lines = 0
    parser.parse(text).iterate({
      enter: (node) => {
        if (node.name === 'Frontmatter')
          lines = text.slice(0, node.to).split('\n').length
      },
    })
    return lines
  }

  it.each([
    ['a closed frontmatter', ['---', 'title: Cadres', 'syntax:', '  split: heading', '---', '', '# Cadres']],
    ['a frontmatter left open', ['---', 'title: Cadres', '', '# Cadres']],
    ['a frontmatter closed by a line that starts with three dashes', ['---', 'title: Cadres', '--- ', '# Cadres']],
    ['a frontmatter without any line inside', ['---', '---', '# Cadres']],
  ])('reads %s on the lines where the core reads it', (_case, lines) => {
    const text = lines.join('\n')
    expect(frontmatterLines(text)).toBe(frontmatterLineCount(text))
    expect(nodes(lines)).toContain('ATXHeading1 # Cadres')
  })

  it('reads the keys of a closed frontmatter in YAML and its closing line as a separator, without a setext heading', () => {
    const found = nodes(['---', 'title: Cadres', 'theme: dsfr', '---', '', 'Texte'])
    expect(found.filter(node => /^(?:Frontmatter|Key|Setext)/.test(node))).toEqual([
      'Frontmatter ---',
      'FrontmatterEdge ---',
      'Key title',
      'Key theme',
      'FrontmatterEdge ---',
    ])
    expect(found).toContain('Paragraph Texte')
  })

  it('comments a line of the frontmatter as YAML', () => {
    const doc = '---\ntitle: Cadres\n---\n\nTexte'
    let state = EditorState.create({ doc, selection: { anchor: 5 }, extensions: deckLanguage() })
    toggleComment({ state, dispatch: transaction => state = transaction.state })
    expect(state.doc.line(2).text).toBe('# title: Cadres')
  })
})
