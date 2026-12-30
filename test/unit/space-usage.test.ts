import { Buffer } from 'node:buffer'
import { describe, expect, it } from 'vitest'
import { markdownToYDocUpdate } from '../../layers/studio/shared/collab/ydoc'
import { ADAPTERS, NOW, useAdapter } from './helpers/adapters'

describe.each(ADAPTERS)('the usage of a space on $name', (adapter) => {
  const db = useAdapter(adapter)

  it('counts the decks, and the bytes of the texts and of the images', async () => {
    const { archive, content, drafts, snapshots } = db.stores
    await expect(archive.usage()).resolves.toEqual({ decks: 0, textBytes: 0, imageBytes: 0, releasedBytes: 0 })
    const raw = '# Été\n'
    const ydoc = markdownToYDocUpdate(raw)
    await content.writer.save({ slug: 'deck', raw, actor: 'unknown', accessFromText: true })
    await drafts.create('brouillon', ydoc)
    await snapshots.add('deck', { raw, authors: [] })
    await db.rows.insert('spaceMedia', [{ spaceId: 1, mediaName: 'a.png', bytes: 3, createdAt: NOW }, { spaceId: 1, mediaName: 'b.png', bytes: 4, createdAt: NOW }])
    await expect(archive.usage()).resolves.toEqual({ decks: 2, textBytes: 2 * Buffer.byteLength(raw) + ydoc.byteLength, imageBytes: 7, releasedBytes: 0 })
  })
})
