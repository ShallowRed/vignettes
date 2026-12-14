import { describe, expect, it } from 'vitest'
import { deckLanguage } from '../../packages/editor/src/utils/editor-markdown'

const parser = deckLanguage().language.parser

function nodes(lines: string[]): string[] {
  const text = lines.join('\n')
  const found: string[] = []
  parser.parse(text).iterate({
    enter: (node) => {
      if (node.type.isTop)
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
})
