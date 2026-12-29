import type { PresentationListItem, TokenListItem } from '#shared/presentations'
import type { Actor } from '../utils/actor'
import { tokenListItem } from '#shared/presentations'
import { listVisiblePresentations } from '../utils/catalog'

/**
 * GET /api/presentations: the decks the actor may list
 * (`listVisiblePresentations`). A failed read answers an error, since an empty
 * list means that nothing is shared. A personal token receives
 * `TOKEN_LIST_FIELDS` alone.
 */
export default defineEventHandler(async (event): Promise<PresentationListItem[] | TokenListItem[]> => {
  const decks = await listVisiblePresentations(event)
  const actor = event.context?.actor as Actor | undefined
  return actor && !actor.token ? decks : decks.map(tokenListItem)
})
