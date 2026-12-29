import { assertOwner, folderGrantSlug } from '../../../../../utils/access'
import { securityLog } from '../../../../../utils/security-log'
import { useProjectPermissionStore } from '../../../../../utils/sources'

/**
 * DELETE /api/admin/projects/:slug/permissions/:userId: revoke a project grant (owner only).
 *
 * @throws {400} the user id is invalid, or the path is invalid or names a subfolder
 */
export default defineEventHandler(async (event) => {
  const owner = await assertOwner(event)

  const slug = folderGrantSlug(event)
  const userId = Number(getRouterParam(event, 'userId'))
  if (!Number.isInteger(userId)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid user id' })
  }

  await useProjectPermissionStore().remove(slug, userId)
  securityLog(event, 'grant-change', { folder: slug, account: userId, role: 'none' }, owner.login)
  return { ok: true }
})
