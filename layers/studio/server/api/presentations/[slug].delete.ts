import { isDeckSlug } from '@vignettes/core/deck'
import { assertPrivileged } from '../../utils/access'
import { hasRoom } from '../../utils/collab'
import { useDeckMeta } from '../../utils/sources'

/**
 * DELETE /api/presentations/:slug: move a deck to the trash, for owners and
 * editors. Refused while a real-time session is open on it.
 */
export default defineEventHandler(async (event) => {
  await assertPrivileged(event)

  const slug = getRouterParam(event, 'slug')
  if (!slug || !isDeckSlug(slug)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  }

  if (hasRoom(slug)) {
    throw createError({ statusCode: 409, statusMessage: 'A collab session is open for this deck; close it first' })
  }

  const trashed = await useDeckMeta().softDelete(slug)
  if (!trashed) {
    throw createError({ statusCode: 404, statusMessage: `No database state for "${slug}" (file decks are managed in git)` })
  }

  return { ok: true }
})
