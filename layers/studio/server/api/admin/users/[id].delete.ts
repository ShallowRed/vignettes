import { assertOwner } from '../../../utils/access'
import { serverConfig } from '../../../utils/config'
import { securityLog } from '../../../utils/security-log'
import { keepingOwner } from '../../../utils/space-lifecycle'
import { assertMember, useAccountStore, useMemberStore } from '../../../utils/users'

/**
 * DELETE /api/admin/users/:id: remove a member and their grants, for the owner.
 * With the space addresses, the account leaves the space and keeps its tokens
 * and its other spaces; without them, it is deleted. Decks and versions stay.
 * An owner is demoted first, so that removing the wrong account takes two
 * steps.
 *
 * @throws {409} `last-owner`: the member became the only open owner of the space meanwhile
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
    await keepingOwner(useMemberStore().leave(id))
    securityLog(event, 'membership-removal', { account: id }, actor.login)
    return { removed: true }
  }
  await useAccountStore().remove(id)
  securityLog(event, 'account-removal', { account: id }, actor.login)
  return { removed: true }
})
