import { AccountRoleSchema } from '#shared/access'
import { z } from 'zod'
import { assertOwner } from '../../../utils/access'
import { securityLog } from '../../../utils/security-log'
import { useAccountStore, useMemberStore } from '../../../utils/users'

const PatchSchema = z.object({
  role: AccountRoleSchema,
}).strict()

/**
 * PATCH /api/admin/users/:id: change the role of an account in the space
 * (owner only), then end its sessions. An owner cannot edit their own role:
 * demotion by accident would lock the space out of user management. The role
 * is read again on each request, so a failure to end the sessions leaves the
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

  const accounts = useAccountStore()
  if (await accounts.getAccount(id) == null) {
    throw createError({ statusCode: 404, statusMessage: 'Unknown user' })
  }
  await useMemberStore().setRole(id, parsed.data.role)
  await accounts.endSessions(id)
  securityLog(event, 'role-change', { account: id, role: parsed.data.role }, actor.login)
  return { ok: true, id, role: parsed.data.role }
})
