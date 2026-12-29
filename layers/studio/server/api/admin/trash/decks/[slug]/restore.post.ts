import { isDeckSlug } from '@vignettes/core/deck'
import { assertPrivileged } from '../../../../../utils/access'

import { useDeckMeta } from '../../../../../utils/sources'

/**
 * POST /api/admin/trash/decks/:slug/restore: bring a trashed deck back. Owners and editors.
 *
 * @throws {400} the slug is invalid
 * @throws {404} no deck has this slug in the trash
 */
export default defineEventHandler(async (event) => {
  await assertPrivileged(event)

  const slug = getRouterParam(event, 'slug')
  if (!slug || !isDeckSlug(slug)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  }

  const restored = await useDeckMeta().restore(slug)
  if (!restored) {
    throw createError({ statusCode: 404, statusMessage: `No trashed deck "${slug}"` })
  }
  return { ok: true }
})
