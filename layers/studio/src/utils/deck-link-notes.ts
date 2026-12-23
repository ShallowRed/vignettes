import type { PresentationListItem } from '#shared/presentations'

/** A deck whose link is copied, with what its reader meets. */
export type LinkedDeck = Pick<PresentationListItem, 'alias' | 'slug' | 'status' | 'published' | 'hasPassword'>

/** The keys of the messages that say what a person needs to open the copied links. */
export function deckLinkNotes(items: readonly LinkedDeck[]): string[] {
  const notes = {
    linksCopiedUnpublished: items.some(item => item.published === false),
    linksCopiedPrivate: items.some(item => item.status === 'private'),
    linksCopiedPassword: items.some(item => item.status === 'semi-private' && item.hasPassword !== false),
  }
  return Object.entries(notes).flatMap(([key, applies]) => applies ? [`catalog.table.${key}`] : [])
}
