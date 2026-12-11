import { isFolderPath } from '#shared/projects'
import { assertOwner } from '../../../../utils/access'
import { hasRoom } from '../../../../utils/collab'
import { useProjectStore } from '../../../../utils/sources'

/**
 * DELETE /api/admin/trash/projects/:slug: permanently erase a trashed folder,
 * its subfolders and their trashed decks; a live deck they hold moves to the
 * parent folder (`ProjectStore.purge`). Owner only, irreversible. Refused while
 * a live deck of the folder has an open collab session.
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
    throw createError({ statusCode: 404, statusMessage: `No trashed folder "${slug}"` })
  }
  return { ok: true }
})
