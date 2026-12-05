import { isDeckSlug } from '@vignettes/core/deck'
import { assertPrivileged } from '../../../utils/access'
import { unfreezeDeck } from '../../../utils/deck-lifecycle'

/**
 * Unfreeze a frozen or archived deck: it becomes live and editable again, and
 * keeps the name of its bundle. An owner or an editor, by a session or a write
 * token.
 * POST /api/presentations/:slug/unfreeze
 *
 * A refusal answers 409 with a code of `LIFECYCLE_REFUSALS` in `data.reason`.
 */
export default defineEventHandler(async (event) => {
  const actor = await assertPrivileged(event)
  const slug = getRouterParam(event, 'slug')
  if (!slug || !isDeckSlug(slug))
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  return await unfreezeDeck(event, actor, slug)
})
