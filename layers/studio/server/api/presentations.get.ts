import type { PresentationListItem, TokenListItem } from '#shared/presentations'
import type { Actor } from '../utils/actor'
import { tokenListItem } from '#shared/presentations'
import { listVisiblePresentations } from '../utils/catalog'

/**
 * GET /api/presentations: the decks the actor may list, each with its status,
 * its folder, its theme, a summary of its grants and whether it has unpublished
 * changes. `listVisiblePresentations` decides which ones, as for the folders.
 *
 * A failed read answers an error: an empty list means that nothing is shared
 * with the actor. Only a session of the actor `listVisiblePresentations`
 * resolved receives each deck whole; a personal token, or an actor this handler
 * cannot read, receives `TOKEN_LIST_FIELDS`, which the command line reads.
 */
export default defineEventHandler(async (event): Promise<PresentationListItem[] | TokenListItem[]> => {
  const decks = await listVisiblePresentations(event)
  const actor = event.context?.actor as Actor | undefined
  return actor && !actor.token ? decks : decks.map(tokenListItem)
})
