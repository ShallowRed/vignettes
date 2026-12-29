import { AccountRoleSchema } from '#shared/access'
import { z } from 'zod'
import { assertOwner } from '../../../utils/access'
import { serverConfig } from '../../../utils/config'
import { securityLog } from '../../../utils/security-log'
import { assertMember, assertMemberRole, useAccountStore, useMemberStore } from '../../../utils/users'

const PatchSchema = z.object({
  role: AccountRoleSchema,
}).strict()

/**
 * PATCH /api/admin/users/:id: change the role of a member, for the owner, who
 * cannot change their own. Without the space addresses, it also ends the
 * sessions of the account. A failure to end them leaves the new role in force,
 * since each request reads it again.
 *
 * @throws {400} `role-not-in-personal-space`: a personal space has one owner, and its other members are viewers
 */
export default defineEventHandler(async (event) => {
  const actor = await assertOwner(event)

  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid user id' })
  }
  if (id === actor.id) {
    throw createError({ statusCode: 400, statusMessage: 'You cannot change your own role' })
  }

  const parsed = PatchSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Body must be { role: owner | editor | viewer }' })
  }

  await assertMember(id)
  await assertMemberRole(parsed.data.role)
  await useMemberStore().setRole(id, parsed.data.role)
  if (!serverConfig().spaceAddresses)
    await useAccountStore().endSessions(id)
  securityLog(event, 'role-change', { account: id, role: parsed.data.role }, actor.login)
  return { ok: true, id, role: parsed.data.role }
})
