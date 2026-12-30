import { assertCanEditDeck } from '../../../utils/access'
import { sessionForTicket } from '../../../utils/actor'
import { mintEditTicket } from '../../../utils/edit-ticket'

/**
 * POST /api/presentations/:slug/edit-ticket: a ticket that opens the shared
 * draft of the deck once, within a minute, for whoever may edit the deck.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug)
    throw createError({ statusCode: 400, statusMessage: 'Missing slug' })
  await assertCanEditDeck(event, slug)
  const session = await sessionForTicket(event)
  if (!session)
    throw createError({ statusCode: 401, statusMessage: 'A session of the studio is required' })
  return { ticket: await mintEditTicket(session.identity, slug, session.endsAt) }
})
