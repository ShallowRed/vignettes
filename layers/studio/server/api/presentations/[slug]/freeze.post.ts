import { FreezeRequestSchema } from '#shared/presentations'
import { isDeckSlug } from '@vignettes/core/deck'
import { assertPrivileged } from '../../../utils/access'
import { freezeDeck } from '../../../utils/deck-lifecycle'

/**
 * Freeze a deck: `/p/<alias>` then serves its published bundle, and its editors
 * cannot edit it until it is unfrozen. `archive: true` archives it,
 * which also takes it out of the public catalog. An owner or an editor, by a
 * session or a write token.
 * POST /api/presentations/:slug/freeze   body: { bundle?, archive? }
 *
 * A refusal answers 409 with a code of `LIFECYCLE_REFUSALS` in `data.reason`.
 */
export default defineEventHandler(async (event) => {
  const actor = await assertPrivileged(event)
  const slug = getRouterParam(event, 'slug')
  if (!slug || !isDeckSlug(slug))
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  const parsed = FreezeRequestSchema.safeParse(await readBody(event) ?? {})
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { bundle?, archive? }' })
  return await freezeDeck(event, actor, slug, parsed.data)
})
