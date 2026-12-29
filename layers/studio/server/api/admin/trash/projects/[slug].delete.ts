import { isFolderPath } from '#shared/projects'
import { assertOwner } from '../../../../utils/access'
import { hasRoom } from '../../../../utils/collab'
import { useProjectStore } from '../../../../utils/sources'

/**
 * DELETE /api/admin/trash/projects/:slug: permanently erase a trashed folder,
 * its subfolders and their trashed decks; a live deck they hold moves to the
 * parent folder (`ProjectStore.purge`). Owner only, irreversible. Refused while
 * a trashed deck it erases has an open collab session.
 *
 * @throws {400} the path is invalid
 * @throws {404} no folder has this path in the trash
 * @throws {409} a real-time session is open on one of the trashed decks
 */
export default defineEventHandler(async (event) => {
  await assertOwner(event)

  const slug = getRouterParam(event, 'slug', { decode: true })
  if (!slug || !isFolderPath(slug)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  }

  const store = useProjectStore()
  const live = new Set(await store.liveDeckSlugs(slug))
  const openDeck = (await store.deckSlugs(slug)).find(deck => !live.has(deck) && hasRoom(deck))
  if (openDeck) {
    throw createError({ statusCode: 409, statusMessage: `A collab session is open on "${openDeck}"; close it first` })
  }

  const purged = await store.purge(slug)
  if (!purged) {
    throw createError({ statusCode: 404, statusMessage: `No trashed folder "${slug}"` })
  }
  return { ok: true }
})
