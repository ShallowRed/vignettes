import { describe, expect, it } from 'vitest'
import { deckLanguage } from '../../layers/studio/src/utils/editor-markdown'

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
    expect(found.filter(node => node.startsWith('SetextHeading'))).toEqual([])
    expect(found.filter(node => node.startsWith('Mdc'))).toEqual([
      'MdcBlockLine ::::Columns',
      'MdcBlockLine :::Column',
      'MdcBlockLine ::Chart',
      'MdcYamlHead ---',
      'MdcBlockLine ::',
      'MdcBlockLine :::',
      'MdcBlockLine ::::',
    ])
    expect(found).toContain('Paragraph :subtitle{text="Couplages"}')
  })

  it('reads a head left open up to the end of the text', () => {
    expect(nodes(['::Chart', '---', 'alt: Ventes']).filter(node => node.startsWith('Mdc'))).toEqual(['MdcBlockLine ::Chart', 'MdcYamlHead ---'])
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
