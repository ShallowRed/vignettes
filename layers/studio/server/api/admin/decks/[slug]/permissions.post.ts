import { HandleGrantBodySchema, mayGrantUntil, mayWriteGrantOf } from '#shared/access'
import { authorOf } from '#shared/presentations'
import { isDeckSlug } from '@vignettes/core/deck'
import { assertCanShareDeck, sharingLimitOn } from '../../../../utils/access'
import { securityLog } from '../../../../utils/security-log'
import { usePermissionStore } from '../../../../utils/sources'
import { inviteToSpace, limitInvitations } from '../../../../utils/users'

/**
 * POST /api/admin/decks/:slug/permissions: grant a deck to an account named by
 * its handle, for whoever may share the deck. A handle that is not a member is
 * invited as a viewer of the space. A sharer other than the owner cannot change
 * their own grant.
 *
 * @throws {403} `data.until`: the grant would outlast the access of the sharer
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug || !isDeckSlug(slug)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  }
  const actor = await assertCanShareDeck(event, slug)

  const parsed = HandleGrantBodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Body must be { account: { provider, handle }, role: editor | viewer }' })
  }
  limitInvitations(actor)

  const { account, role, expiresAt } = parsed.data
  const until = expiresAt ? new Date(expiresAt) : null
  // Checked before the invitation, which may create an account.
  const limit = await sharingLimitOn(actor, slug)
  if (!mayGrantUntil(limit, { role, expiresAt: until })) {
    throw createError({ statusCode: 403, statusMessage: 'A grant you give ends by the end of your own access', data: { until: limit?.toISOString() } })
  }

  const user = await inviteToSpace(account, { role: 'viewer', by: authorOf(actor) })
  if (!mayWriteGrantOf(actor, user.id)) {
    throw createError({ statusCode: 403, statusMessage: 'You cannot change your own grant' })
  }
  await usePermissionStore().set(slug, user.id, role, authorOf(actor), until)
  securityLog(event, 'grant-change', { deck: slug, account: user.id, role, until: until?.toISOString() }, actor.login)
  return { ok: true, slug, userId: user.id, login: user.login, role }
})
