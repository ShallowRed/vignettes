import { GrantBodySchema, mayGrantUntil, mayWriteGrantOf } from '#shared/access'
import { isDeckSlug } from '@vignettes/core/deck'
import { assertCanShareDeck, sharingLimitOn } from '../../../../../utils/access'
import { securityLog } from '../../../../../utils/security-log'
import { usePermissionStore } from '../../../../../utils/sources'
import { isMember } from '../../../../../utils/users'

/**
 * PUT /api/admin/decks/:slug/permissions/:userId: grant editor/viewer on a deck.
 * The owner grants any member of the space by its id. Another sharer changes the
 * grants the deck already lists: an id is how the owner's account picker names an
 * account, and accepting any id would let a sharer read every login through the
 * grant list.
 * A sharer adds an account by its handle, through `POST .../permissions`, never
 * writes their own grant, and extends no grant past their own access
 * (`mayGrantUntil`).
 *
 * @throws {400} the slug, the user id or the body is invalid
 * @throws {400} `deck-limit`: no deck has this slug, and the space is at its limit of decks
 * @throws {403} the sharer would change their own grant
 * @throws {403} `data.until`: the grant would outlast the access of the sharer, which ends at that date
 * @throws {404} the account is not a member, or the deck lists no grant for it
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  const userId = Number(getRouterParam(event, 'userId'))
  if (!slug || !isDeckSlug(slug) || !Number.isInteger(userId)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug or user id' })
  }
  const actor = await assertCanShareDeck(event, slug)

  const parsed = GrantBodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Body must be { role: editor | viewer }' })
  }

  const listed = (await usePermissionStore().listForDeck(slug)).find(grant => grant.userId === userId)
  const known = actor.role === 'owner' ? await isMember(userId) : listed !== undefined
  if (!known) {
    throw createError({ statusCode: 404, statusMessage: 'Unknown user' })
  }
  if (!mayWriteGrantOf(actor, userId)) {
    throw createError({ statusCode: 403, statusMessage: 'You cannot change your own grant' })
  }
  const until = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null
  const limit = await sharingLimitOn(actor, slug)
  if (!mayGrantUntil(limit, { role: parsed.data.role, expiresAt: until }, listed)) {
    throw createError({ statusCode: 403, statusMessage: 'A grant you give ends by the end of your own access', data: { until: limit?.toISOString() } })
  }

  await usePermissionStore().set(slug, userId, parsed.data.role, actor.login ?? 'unknown', until)
  securityLog(event, 'grant-change', { deck: slug, account: userId, role: parsed.data.role, until: until?.toISOString() }, actor.login)
  return { ok: true, slug, userId, role: parsed.data.role }
})
