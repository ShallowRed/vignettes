import { isDeckSlug } from '@vignettes/core/deck'
import { assertPrivileged } from '../../../utils/access'
import { unfreezeDeck } from '../../../utils/deck-lifecycle'

/**
 * POST /api/presentations/:slug/unfreeze: make a frozen or archived deck live
 * and editable again, for owners and editors. It keeps the name of its bundle
 * for the next freeze.
 *
 * @throws {409} `not-frozen`: the deck is live
 * @throws {409} `changed`: the deck changed during the request
 */
export default defineEventHandler(async (event) => {
  const actor = await assertPrivileged(event)
  const slug = getRouterParam(event, 'slug')
  if (!slug || !isDeckSlug(slug))
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  return await unfreezeDeck(event, actor, slug)
})
