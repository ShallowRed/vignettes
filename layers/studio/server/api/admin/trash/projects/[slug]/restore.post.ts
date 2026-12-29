import { isFolderPath } from '#shared/projects'
import { ParentFolderNotLiveError } from '../../../../../db/ports'
import { assertPrivileged } from '../../../../../utils/access'
import { useProjectStore } from '../../../../../utils/sources'

/**
 * POST /api/admin/trash/projects/:slug/restore: restore a folder and its whole
 * subtree, trashed subfolders and decks included. A subfolder comes back once
 * its top-level folder is live.
 *
 * @throws {400} the path is invalid
 * @throws {404} no folder has this path in the trash
 * @throws {409} the folder of this subfolder is in the trash
 */
export default defineEventHandler(async (event) => {
  await assertPrivileged(event)

  const slug = getRouterParam(event, 'slug', { decode: true })
  if (!slug || !isFolderPath(slug)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  }

  const restored = await useProjectStore().restore(slug).catch((error) => {
    throw error instanceof ParentFolderNotLiveError ? createError({ statusCode: 409, statusMessage: 'Restore its folder first' }) : error
  })
  if (!restored) {
    throw createError({ statusCode: 404, statusMessage: `No trashed folder "${slug}"` })
  }
  return { ok: true }
})
