import type { PresentationListItem, TokenListItem } from '#shared/presentations'
import type { Actor } from '../utils/actor'
import { tokenListItem } from '#shared/presentations'
import { listVisiblePresentations } from '../utils/catalog'

/**
 * Catalog endpoint. Visibility is decided by the shared `canList` on the actor's
 * role plus any grant — see `listVisiblePresentations`, the access-filtered
 * source of truth shared with the projects endpoint.
 * A failed read answers an error: an empty list means that nothing is shared
 * with the actor. Only a session of the actor `listVisiblePresentations`
 * resolved receives each deck whole; a personal token, or an actor this
 * handler cannot read, receives the fields the command line reads.
 */
export default defineEventHandler(async (event): Promise<PresentationListItem[] | TokenListItem[]> => {
  const decks = await listVisiblePresentations(event)
  const actor = event.context?.actor as Actor | undefined
  return actor && !actor.token ? decks : decks.map(tokenListItem)
})
