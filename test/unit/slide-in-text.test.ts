import { describe, expect, it } from 'vitest'
import { slideInText } from '../../site/app/utils/slide-in-text.ts'

const DECK = '---\ntitle: Essai\n---\n\n# Un\n\n---\n\n## Deux\n\nTexte\n\n----\n\nSans titre\n\n---\n\n## Deux\n\nAutre texte\n'

describe('slideInText', () => {
  it('finds a slide in a text that gained one before it, by its text, or by its title once it changed', () => {
    const later = DECK.replace('# Un', '# Ouverture\n\n---\n\n# Un, changé')
    expect(slideInText('1/0', DECK, DECK)).toBe('1/0')
    expect(slideInText('1/0', DECK, later)).toBe('2/0')
    expect(slideInText('1/1', DECK, later)).toBe('2/1')
    expect(slideInText('2/0', DECK, later)).toBe('3/0')
    const titled = later.replace('Un, changé', 'Un\n\nPlus long')
    expect(slideInText('0/0', DECK, titled)).toBe('1/0')
  })

  it('finds none when the slide left, when two answer, and when the deck never had it', () => {
    expect(slideInText('0/0', DECK, DECK.replace('# Un', '# Autre'))).toBeUndefined()
    expect(slideInText('1/0', DECK, DECK.replace('\nTexte', '\nTexte changé'))).toBeUndefined()
    expect(slideInText('9/0', DECK, `${DECK}\n`)).toBeUndefined()
  })
})
