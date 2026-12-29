import { assertOwner } from '../../../utils/access'
import { serverConfig } from '../../../utils/config'
import { securityLog } from '../../../utils/security-log'
import { assertMember, useAccountStore, useMemberStore } from '../../../utils/users'

/**
 * DELETE /api/admin/users/:id: remove a member and every grant it holds (owner
 * only). With the space addresses, the account leaves the space and keeps its
 * tokens and its other spaces (`scripts/account-remove.ts` deletes an account);
 * without them, the account is deleted. Permanent, but not destructive of
 * content: decks and versions never belong to a user. Guards: not yourself (no
 * lock-out), and never an owner (demote first, so removing the wrong account
 * stays a two-step act). A live session of the member has no role in the space
 * from its next request: the account that left keeps its identity, and the
 * session of a deleted one is anonymous, since `getActor` refuses a session
 * whose id names no row and the store never gives that id to another account.
 *
 * @throws {400} the user id is invalid, or names the account of the request or an owner
 * @throws {404} the account is not a member of the space
 */
export default defineEventHandler(async (event) => {
  const actor = await assertOwner(event)

  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id))
    throw createError({ statusCode: 400, statusMessage: 'Invalid user id' })
  if (id === actor.id)
    throw createError({ statusCode: 400, statusMessage: 'You cannot remove your own account' })

  if (await assertMember(id) === 'owner')
    throw createError({ statusCode: 400, statusMessage: 'Demote an owner before removing the account' })

  if (serverConfig().spaceAddresses) {
    await useMemberStore().leave(id)
    securityLog(event, 'membership-removal', { account: id }, actor.login)
    return { removed: true }
  }
  await useAccountStore().remove(id)
  securityLog(event, 'account-removal', { account: id }, actor.login)
  return { removed: true }
})
