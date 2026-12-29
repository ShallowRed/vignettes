import { GrantBodySchema, mayGrantUntil, mayWriteGrantOf } from '#shared/access'
import { authorOf } from '#shared/presentations'
import { isDeckSlug } from '@vignettes/core/deck'
import { assertCanShareDeck, sharingLimitOn } from '../../../../../utils/access'
import { securityLog } from '../../../../../utils/security-log'
import { usePermissionStore } from '../../../../../utils/sources'
import { isMember } from '../../../../../utils/users'

/**
 * PUT /api/admin/decks/:slug/permissions/:userId: change a grant on a deck. An
 * owner names any member of the space. Another sharer names an account the deck
 * already lists, since any id would let them read every login, and cannot
 * change their own grant.
 *
 * @throws {403} `data.until`: the grant would outlast the access of the sharer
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

  await usePermissionStore().set(slug, userId, parsed.data.role, authorOf(actor), until)
  securityLog(event, 'grant-change', { deck: slug, account: userId, role: parsed.data.role, until: until?.toISOString() }, actor.login)
  return { ok: true, slug, userId, role: parsed.data.role }
})
