import { isFolderPath } from '#shared/projects'
import { assertOwner } from '../../../utils/access'
import { hasRoom } from '../../../utils/collab'
import { useProjectStore } from '../../../utils/sources'

/**
 * DELETE /api/admin/projects/:slug: move the folder, its subfolders and their
 * decks to the trash (soft cascade, reversible). Owner only, and refused while
 * any deck of the subtree has an open collab session.
 *
 * @throws {400} the slug is invalid
 * @throws {404} no live folder has this path
 * @throws {409} a real-time session is open on one of the decks
 */
export default defineEventHandler(async (event) => {
  await assertOwner(event)

  const slug = getRouterParam(event, 'slug', { decode: true })
  if (!slug || !isFolderPath(slug)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  }

  const store = useProjectStore()
  const openDeck = (await store.liveDeckSlugs(slug)).find(hasRoom)
  if (openDeck) {
    throw createError({ statusCode: 409, statusMessage: `A collab session is open on "${openDeck}"; close it first` })
  }

  const trashed = await store.softDelete(slug)
  if (!trashed) {
    throw createError({ statusCode: 404, statusMessage: `No folder "${slug}"` })
  }
  return { ok: true }
})
