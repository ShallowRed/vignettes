import type { LinkedDeck } from '../../layers/studio/src/utils/deck-link-notes'
import { describe, expect, it } from 'vitest'
import { deckLinkNotes } from '../../layers/studio/src/utils/deck-link-notes'

const deck = (fields: Partial<LinkedDeck>): LinkedDeck => ({ slug: 'talk', status: 'public', ...fields })
const notes = (...decks: Partial<LinkedDeck>[]) => deckLinkNotes(decks.map(deck)).map(key => key.replace('catalog.table.linksCopied', ''))

describe('the message of a copied link', () => {
  it('says nothing of a public presentation', () => {
    expect(notes({ published: true })).toEqual([])
    expect(notes({})).toEqual([])
  })

  it('says each thing that a person needs to open the presentation', () => {
    expect(notes({ status: 'private', published: true })).toEqual(['Private'])
    expect(notes({ status: 'private', published: false })).toEqual(['Unpublished', 'Private'])
    expect(notes({ status: 'semi-private', hasPassword: true })).toEqual(['Password'])
  })

  it('names no password for a presentation that waits for one', () => {
    expect(notes({ status: 'semi-private', hasPassword: false })).toEqual([])
  })

  it('gathers what applies to a selection', () => {
    expect(notes({ published: false }, { status: 'private' }, { status: 'semi-private' })).toEqual(['Unpublished', 'Private', 'Password'])
  })
})
