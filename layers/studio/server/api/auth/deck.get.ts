import { assertSignedIn, decidePageAccess } from '../../utils/access'

/**
 * GET /api/auth/deck?page=<path>: whether the signed-in account may open the
 * deck of this page, with its password when it has one. The login page asks
 * before it leads there, since the deck origin does not know the account of a
 * request without a ticket. A deck closed to the account answers 404, as a page
 * that names no deck.
 *
 * @throws {404} the page names no deck, or one closed to the account
 */
export default defineEventHandler(async (event) => {
  await assertSignedIn(event)
  const { page } = getQuery(event)
  const access = typeof page === 'string' ? await decidePageAccess(event, page) : null
  if (!access || access.decision.outcome === 'deny')
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return { open: true }
})
