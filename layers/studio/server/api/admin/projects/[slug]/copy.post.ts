import { isFolderPath } from '#shared/projects'
import { CopyFolderSchema } from '#shared/spaces/copy'
import { copyFolder } from '../../../../utils/space-copy'

/**
 * POST /api/admin/projects/:slug/copy `{ space }`: copy a folder with its
 * subfolders and their decks to another space, for an owner of this one who is
 * an owner or an editor of the other. All of it arrives, or nothing.
 *
 * @throws {400} `deck-limit`, `folder-limit`, `text-limit`: the other space lacks room
 * @throws {413} `space-full`, `space-storage-full`: the other space lacks room for the images
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug', { decode: true })
  const parsed = CopyFolderSchema.safeParse(await readBody(event))
  if (!slug || !isFolderPath(slug) || !parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { space }' })
  await copyFolder(event, slug, parsed.data)
  setResponseStatus(event, 201)
  return { copied: true }
})
