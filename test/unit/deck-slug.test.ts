import { isDeckSlug } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { slugifyDeck } from '../../layers/studio/shared/presentations/deck-slug'

describe('slugifyDeck', () => {
  it('gives a deck slug from a title: lower case, without accents or signs', () => {
    expect(slugifyDeck('Bilan du mois, été 2026 !')).toBe('bilan-du-mois-ete-2026')
    expect(isDeckSlug(slugifyDeck('Réunion d’équipe'))).toBe(true)
  })
})
