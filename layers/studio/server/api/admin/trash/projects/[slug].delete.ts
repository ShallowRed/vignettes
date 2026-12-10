import { isFolderPath } from '#shared/projects'
import { assertOwner } from '../../../../utils/access'
import { hasRoom } from '../../../../utils/collab'
import { useProjectStore } from '../../../../utils/sources'

/**
 * DELETE /api/admin/trash/projects/:slug: permanently erase a trashed folder,
 * its subfolders and every deck they hold. Owner only, irreversible. Refused
 * while any of those decks has an open collab session.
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

  const purged = await store.purge(slug)
  if (!purged) {
    throw createError({ statusCode: 404, statusMessage: `No folder "${slug}"` })
  }
  return { ok: true }
})
