import { safeRedirectPath } from '#shared/access'
import { isDeckPage } from '#shared/origins'
import { requestSide } from '../utils/deck-origin'
import { redeemDeckTicket } from '../utils/deck-pass'
import { deckOfPagePath } from '../utils/sources'

/**
 * GET /deck-pass?ticket=…&to=<deck page>, on the deck origin: exchange the
 * ticket for the view pass of its deck, then open the page. An invalid ticket
 * opens it without a pass. No cache keeps the answer, whose address carries the
 * ticket.
 */
export default defineEventHandler(async (event) => {
  if (requestSide(event) !== 'decks')
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
  const { ticket, to } = getQuery(event)
  const target = safeRedirectPath(to)
  if (!isDeckPage(target))
    return sendRedirect(event, '/', 302)
  const slug = await deckOfPagePath(target)
  if (slug && typeof ticket === 'string')
    await redeemDeckTicket(event, ticket, slug)
  return sendRedirect(event, target, 302)
})
