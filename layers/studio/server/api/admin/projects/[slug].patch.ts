import { isFolderPath, ProjectPatchSchema, renamedSubfolderPath } from '#shared/projects'
import { parentOf } from '@vignettes/core/deck'
import { isReservedProjectSlug } from '../../../db/slugs'
import { assertPrivileged } from '../../../utils/access'

import { useProjectStore } from '../../../utils/sources'

/**
 * PATCH /api/admin/projects/:slug: rename, recolor, reorder, or change the path
 * of a folder. Privileged only. `slug` is the new folder path, under the same
 * parent. A path change cascades to the folder's subfolders, decks and grants
 * (simple cascade: old `/projects/<path>` links stop resolving).
 *
 * @throws {400} the path or the body is invalid, or the new path has another parent
 * @throws {404} no live folder has this path
 * @throws {409} the new path, or the one of a renamed subfolder, is taken or reserved
 */
export default defineEventHandler(async (event) => {
  await assertPrivileged(event)

  const slug = getRouterParam(event, 'slug', { decode: true })
  if (!slug || !isFolderPath(slug)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  }

  const parsed = ProjectPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Body must be { slug?, title?, color?, icon?, order? }' })
  }

  const store = useProjectStore()
  const { slug: nextSlug, ...meta } = parsed.data

  // A path change cascades first, then the other fields apply on the new key.
  let targetSlug = slug
  if (nextSlug && nextSlug !== slug) {
    if (!isFolderPath(nextSlug)) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid slug (letters, digits, dashes, underscores)' })
    }
    if (parentOf(nextSlug) !== parentOf(slug)) {
      throw createError({ statusCode: 400, statusMessage: 'A folder keeps its parent' })
    }
    const renamedChildren = (await store.children(slug)).map(child => renamedSubfolderPath(child, nextSlug))
    for (const path of [nextSlug, ...renamedChildren]) {
      if (isReservedProjectSlug(path) || await store.slugExists(path))
        throw createError({ statusCode: 409, statusMessage: `Slug "${path}" is not available` })
    }
    const renamed = await store.rename(slug, nextSlug)
    if (!renamed) {
      throw createError({ statusCode: 404, statusMessage: `No folder "${slug}"` })
    }
    targetSlug = nextSlug
  }

  const project = await store.update(targetSlug, meta)
  if (!project) {
    throw createError({ statusCode: 404, statusMessage: `No folder "${targetSlug}"` })
  }
  return project
})
