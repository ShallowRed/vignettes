import { GrantBodySchema } from '#shared/access'
import { authorOf } from '#shared/presentations'
import { assertOwner, folderGrantSlug } from '../../../../../utils/access'
import { securityLog } from '../../../../../utils/security-log'
import { useProjectPermissionStore } from '../../../../../utils/sources'
import { assertMember } from '../../../../../utils/users'

/**
 * PUT /api/admin/projects/:slug/permissions/:userId — grant editor/viewer on a
 * whole project (owner only). A viewer grant lets the user see every deck in the
 * project (private ones included); an editor grant lets them edit them all.
 */
export default defineEventHandler(async (event) => {
  const owner = await assertOwner(event)

  const slug = folderGrantSlug(event)
  const userId = Number(getRouterParam(event, 'userId'))
  if (!Number.isInteger(userId)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid user id' })
  }

  const parsed = GrantBodySchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Body must be { role: editor | viewer }' })
  }

  await assertMember(userId)

  await useProjectPermissionStore().set(slug, userId, parsed.data.role, authorOf(owner), parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null)
  securityLog(event, 'grant-change', { folder: slug, account: userId, role: parsed.data.role, until: parsed.data.expiresAt ?? undefined }, owner.login)
  return { ok: true, project: slug, userId, role: parsed.data.role }
})
