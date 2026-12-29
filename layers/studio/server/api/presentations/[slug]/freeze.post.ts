import { FreezeRequestSchema } from '#shared/presentations'
import { isDeckSlug } from '@vignettes/core/deck'
import { assertPrivileged } from '../../../utils/access'
import { freezeDeck } from '../../../utils/deck-lifecycle'

/**
 * POST /api/presentations/:slug/freeze, body `{ bundle?, archive? }`: serve the
 * published bundle of a deck at `/p/<alias>` and close its text to edits, for
 * owners and editors. `archive` also takes it out of the public catalog.
 *
 * @throws {409} `no-alias`: `/p/` cannot lead to the bundle of a deck without an alias
 * @throws {409} `no-bundle`: the bundle does not hold the page of this deck
 * @throws {409} `unpublished`: the bundle is not in the static bucket of the instance
 * @throws {409} `stale`: the bundle was built from another text than the published version
 * @throws {409} `name-taken`: another deck answers to the name of the bundle
 * @throws {409} `already`: the deck is in the requested state
 * @throws {409} `changed`: the deck changed during the request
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
