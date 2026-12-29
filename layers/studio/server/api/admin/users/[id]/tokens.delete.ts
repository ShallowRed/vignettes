import { assertOwner } from '../../../../utils/access'
import { serverConfig } from '../../../../utils/config'
import { useTokenStore } from '../../../../utils/personal-token'
import { securityLog } from '../../../../utils/security-log'
import { assertMember } from '../../../../utils/users'

/**
 * DELETE /api/admin/users/:id/tokens: revokes every active personal token of a
 * member (owner only). With the space addresses, a token acts in every space of
 * its account, and the route answers 403.
 *
 * @throws {400} the user id is invalid
 * @throws {403} the instance has the space addresses
 * @throws {404} the account is not a member of the space
 */
export default defineEventHandler(async (event): Promise<{ revoked: number }> => {
  const actor = await assertOwner(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id))
    throw createError({ statusCode: 400, statusMessage: 'Invalid user id' })
  await assertMember(id)
  if (serverConfig().spaceAddresses)
    throw createError({ statusCode: 403, statusMessage: 'The tokens of an account act in its other spaces' })
  const revoked = await useTokenStore().revokeAllForUser(id, new Date())
  securityLog(event, 'token-revocation', { account: id, tokens: revoked }, actor.login)
  return { revoked }
})
