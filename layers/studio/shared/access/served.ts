import type { PublicationStatus } from './status'

/** What opens a deck to a person without a named right on it. */
export interface DeckAccess {
  status: PublicationStatus
  accessPasswordHash?: string
}

/**
 * The deck as its space serves it: in a space that does not publish, a deck is
 * private and has no password, whatever its row or its text holds.
 */
export function servedAccess<Deck extends DeckAccess>(deck: Deck, publishes: boolean): Deck {
  return publishes ? deck : { ...deck, status: 'private', accessPasswordHash: undefined }
}
