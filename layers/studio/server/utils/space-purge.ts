import { closedLongBefore, erasedLongBefore, weightLabel } from '#shared/spaces'
import { serverConfig } from './config'
import { useInstanceStores } from './db'
import { eraseMedia, eraseSpaceMedia } from './media-store'

const HEARTBEAT_TIMEOUT_MS = 10_000
/** An image just sent waits for the text that cites it. */
const UPLOAD_KEPT_MS = 24 * 60 * 60 * 1000

/**
 * One run of the end of the closed spaces and accounts (`PurgeStore`), which the
 * task `spaces:purge` starts; nothing without `NUXT_SPACE_PURGE`. The rows go
 * first, so that nothing opens an image any longer, and the images
 * `MEDIA_KEPT_DAYS` later. The images that the deleted decks of an open space
 * leave go after as many days. A run stopped between two steps leaves a state that
 * the next one takes over, and a failure on one space stops no other. Throws
 * when something failed, and before it erases anything when there is more than
 * the limit: such a number may come from a defect.
 */
export async function purgeSpaces(): Promise<void> {
  const { spacePurge: limit, purgeHeartbeatUrl } = serverConfig()
  if (!limit)
    return
  const { purge } = useInstanceStores()
  const now = new Date()
  const before = closedLongBefore(now)

  const due = await purge.due(before)
  const total = due.accounts.length + due.spaces.length
  if (total > limit)
    throw new Error(`[purge] ${total} spaces and accounts are to erase, and NUXT_SPACE_PURGE admits ${limit}: nothing is erased`)

  let failures = 0
  const each = async (what: string, ids: number[], erase: (id: number) => Promise<string | null>) => {
    for (const id of ids) {
      try {
        const done = await erase(id)
        if (done)
          console.info(`[purge] ${what} ${id} ${done}`)
      }
      catch (error) {
        failures++
        // The error of a query prints its parameters, which can hold the login of the person: its cause gives the message of PostgreSQL alone.
        const { cause } = error as { cause?: unknown }
        console.error(`[purge] ${what} ${id} stays:`, cause ? String(cause) : error)
      }
    }
  }
  await each('account', due.accounts, async (id) => {
    const erased = await purge.eraseAccount(id, before)
    return erased && `erased${erased.space ? `, with the space ${erased.space.id} (decks: ${erased.space.decks})` : ''}`
  })
  await each('space', due.spaces, async (id) => {
    const erased = await purge.eraseSpace(id, before)
    return erased && `erased (decks: ${erased.decks})`
  })
  // Read after the spaces: an account they alone had invited belongs to none now.
  await each('invited account', await purge.dueInvitations(before), async id => await purge.eraseInvited(id, before) ? 'erased' : null)
  await each('images of the space', await purge.pendingImages(erasedLongBefore(now)), async (id) => {
    await eraseSpaceMedia(id)
    await purge.imagesErased(id)
    return 'erased'
  })
  await each('unused images of the space', await purge.openSpaces(), async (id) => {
    await purge.releaseUnused(id, new Date(now.getTime() - UPLOAD_KEPT_MS))
    const taken = await purge.takeReleased(id, erasedLongBefore(now))
    if (!taken)
      return null
    const { takenAt, images } = taken
    await eraseMedia(id, images.map(image => image.name))
    await purge.imagesRemoved(id, takenAt)
    return `erased (${images.length}, ${weightLabel(images.reduce((sum, image) => sum + image.bytes, 0), 'en')})`
  })
  if (failures > 0)
    throw new Error(`[purge] ${failures} erasures failed: the next run takes them again`)

  if (purgeHeartbeatUrl) {
    const { ok, status } = await fetch(purgeHeartbeatUrl, { method: 'POST', signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS) })
    if (!ok)
      throw new Error(`[purge] the monitor refused the signal: ${status}`)
  }
}
