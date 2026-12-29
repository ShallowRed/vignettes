import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { STORE_RETRY_MS, storePendingRooms, useCollabServer, useDraftStore } from '../../layers/studio/server/utils/collab'
import { useStores } from '../../layers/studio/server/utils/db'
import { useDbContent } from '../../layers/studio/server/utils/sources'
import { withSpace } from '../../layers/studio/server/utils/space'
import { yDocUpdateToMarkdown } from '../../layers/studio/shared/collab/ydoc'
import { stubH3Globals, useMigratedTestDb } from './helpers/server-db'

// The sockets and the timers of Hocuspocus run outside any request and any
// `withSpace`: these tests run there too, and reach the stores in a space only
// to seed and to read.
stubH3Globals()
let cleanup: () => Promise<void>
beforeAll(async () => {
  cleanup = await useMigratedTestDb()
})
afterAll(async () => cleanup())

const server = () => useCollabServer()

async function editedRoom(slug: string) {
  await withSpace(1, () => useDbContent().writer.save({ slug, raw: '# room', actor: 'unknown', accessFromText: true }))
  const connection = await server().openDirectConnection(slug, { deck: slug, space: 1 })
  await connection.transact(document => document.getText('codemirror').insert(0, '# edited\n'))
  return connection
}

async function storedText(slug: string) {
  const stored = await withSpace(1, () => useDraftStore().load(slug))
  return stored && yDocUpdateToMarkdown(stored)
}

describe('a room edited outside any space', () => {
  it('is stored when the server stops', async () => {
    const connection = await editedRoom('stopping')
    await storePendingRooms()
    expect(await storedText('stopping')).toBe('# edited\n# room')
    await connection.disconnect()
  })

  it('is stored once the save debounce ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const connection = await editedRoom('debounced')
      expect(await storedText('debounced')).toBe('# room')
      await vi.advanceTimersByTimeAsync(server().configuration.debounce)
      await vi.waitFor(async () => expect(await storedText('debounced')).toBe('# edited\n# room'))
      await connection.disconnect()
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('is stored at the next try after a failed store', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const connection = await editedRoom('retried')
      const update = vi.spyOn(withSpace(1, () => useStores()).drafts, 'update')
      update.mockRejectedValueOnce(new Error('disk full'))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await connection.disconnect({ unloadImmediately: false })
      await server().debouncer.executeNow('onStoreDocument-retried')
      expect(update).toHaveBeenCalledTimes(1)
      expect(await storedText('retried')).toBe('# room')
      await vi.advanceTimersByTimeAsync(STORE_RETRY_MS)
      await vi.waitFor(async () => expect(await storedText('retried')).toBe('# edited\n# room'))
      await vi.waitFor(() => expect(server().documents.has('retried')).toBe(false))
    }
    finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
    }
  })
})
