import { assertOwner } from '../../../utils/access'
import { roleInSpace } from '../../../utils/actor'
import { securityLog } from '../../../utils/security-log'
import { useAccountStore } from '../../../utils/users'

/**
 * DELETE /api/admin/users/:id — remove an account and every grant it holds
 * (owner only). Permanent, but not destructive of content: decks and versions
 * never belong to a user. Guards: not yourself (no lock-out), and never an
 * owner (demote first, so removing the wrong account stays a two-step act).
 * A live session of the removed account is anonymous from its next request:
 * `getActor` refuses a session whose id names no row, and the store never gives
 * that id to another account.
 */
export default defineEventHandler(async (event) => {
  const actor = await assertOwner(event)

  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id))
    throw createError({ statusCode: 400, statusMessage: 'Invalid user id' })
  if (id === actor.id)
    throw createError({ statusCode: 400, statusMessage: 'You cannot remove your own account' })

  const store = useAccountStore()
  if (!await store.getAccount(id))
    throw createError({ statusCode: 404, statusMessage: 'Unknown user' })
  if (await roleInSpace(id) === 'owner')
    throw createError({ statusCode: 400, statusMessage: 'Demote an owner before removing the account' })

  await store.remove(id)
  securityLog(event, 'account-removal', { account: id }, actor.login)
  return { removed: true }
})
