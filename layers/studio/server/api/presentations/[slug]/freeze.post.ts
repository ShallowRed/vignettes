import { FreezeRequestSchema } from '#shared/presentations'
import { isDeckSlug } from '@vignettes/core/deck'
import { assertPrivileged } from '../../../utils/access'
import { freezeDeck } from '../../../utils/deck-lifecycle'

/**
 * POST /api/presentations/:slug/freeze, body `{ bundle?, archive? }`: freeze a
 * deck. `/p/<alias>` then serves its published bundle, and its editors cannot
 * edit it until it is unfrozen. `archive: true` archives it, which also takes it
 * out of the public catalog. Without `bundle`, the freeze takes the first name
 * whose bundle holds the page of the deck: its last bundle, its alias, then its
 * slug. Owners and editors, by a session or a write token. Answers `{ slug,
 * lifecycle, frozenBundle }`.
 *
 * @throws {400} the slug or the body is invalid
 * @throws {404} the deck does not exist
 * @throws {409} the space is not the first one
 * @throws {409} `no-alias`: `/p/` cannot lead to the bundle of a deck without an alias
 * @throws {409} `no-bundle`: the bundle does not hold the page of this deck
 * @throws {409} `unpublished`: the instance has a static bucket, and the bundle has no publication mark there
 * @throws {409} `stale`: the bundle was built from another text than the published version, or the deck has none
 * @throws {409} `name-taken`: another deck, in the trash included, answers to the name of the bundle
 * @throws {409} `already`: the deck is in the requested state
 * @throws {409} `changed`: the published version or the state changed during the request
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
