import { AccountRoleSchema } from '#shared/access'
import { z } from 'zod'
import { assertOwner } from '../../../utils/access'
import { serverConfig } from '../../../utils/config'
import { securityLog } from '../../../utils/security-log'
import { answeringRefusals } from '../../../utils/space-lifecycle'
import { assertMember, assertMemberRole, useAccountStore, useMemberStore } from '../../../utils/users'

const PatchSchema = z.object({
  role: AccountRoleSchema,
}).strict()

/**
 * PATCH /api/admin/users/:id: change the role of a member of the space
 * (owner only), then end its sessions. With the space addresses, the sessions
 * act in its other spaces too, and go on. An owner cannot edit their own role:
 * demotion by accident would lock the space out of user management. Two owners
 * who demote each other at the same time leave one: the second request gets a
 * 409. A personal space keeps its one owner, and its other members are viewers.
 * The role is read again on each request, so a failure to end the sessions leaves the
 * new role in force, and the route answers that error.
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
  await answeringRefusals(useMemberStore().setRole(id, parsed.data.role))
  if (!serverConfig().spaceAddresses)
    await useAccountStore().endSessions(id)
  securityLog(event, 'role-change', { account: id, role: parsed.data.role }, actor.login)
  return { ok: true, id, role: parsed.data.role }
})
