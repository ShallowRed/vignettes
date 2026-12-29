import { isDeckSlug } from '@vignettes/core/deck'
import { assertPrivileged } from '../../../utils/access'
import { unfreezeDeck } from '../../../utils/deck-lifecycle'

/**
 * POST /api/presentations/:slug/unfreeze: make a frozen or archived deck live
 * and editable again. It keeps the name of its bundle for the next freeze.
 * Owners and editors, by a session or a write token. Answers `{ slug, lifecycle,
 * frozenBundle }`.
 *
 * @throws {400} the slug is invalid
 * @throws {404} the deck does not exist
 * @throws {409} `not-frozen`: the deck is live
 * @throws {409} `changed`: the state changed during the request
 */
export default defineEventHandler(async (event) => {
  const actor = await assertPrivileged(event)
  const slug = getRouterParam(event, 'slug')
  if (!slug || !isDeckSlug(slug))
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  return await unfreezeDeck(event, actor, slug)
})
