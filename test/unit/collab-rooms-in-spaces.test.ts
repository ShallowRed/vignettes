import type { SpaceStores } from '../../layers/studio/server/db/ports'
import type { AccountAuthor } from '../../layers/studio/shared/presentations/authors'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { unpublishedChanges } from '../../layers/studio/server/utils/catalog'
import { announcePublication, currentDraftText, followPublication, hasRoom, recordDraftSnapshot, STORE_RETRY_MS, useCollabServer, writeDraftText } from '../../layers/studio/server/utils/collab'
import { useDbContent } from '../../layers/studio/server/utils/sources'
import { currentSpace, withSpace } from '../../layers/studio/server/utils/space'
import { roomName } from '../../layers/studio/shared/collab/room'
import { yDocUpdateToMarkdown } from '../../layers/studio/shared/collab/ydoc'
import { ADAPTERS, useAdapter } from './helpers/adapters'
import { stubH3Globals } from './helpers/server-db'

// Two spaces hold a deck of the same slug, on PostgreSQL, the one database that
// takes a second space.
stubH3Globals()
const fixture = vi.hoisted(() => ({ inSpace: undefined as unknown as (space: number) => SpaceStores }))
vi.mock('../../layers/studio/server/utils/db', () => ({ useStores: () => fixture.inSpace(currentSpace()) }))

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const server = () => useCollabServer()
let second: number

const ANN = { id: 1, login: 'ann' }
const BOB = { id: 2, login: 'bob' }
const CID = { id: 3, login: 'cid' }

const publish = (space: number, raw: string) => withSpace(space, () => useDbContent().writer.save({ slug: 'deck', raw, actor: 'unknown', accessFromText: true }))
const openRoom = (space: number, user: AccountAuthor) => server().openDirectConnection(roomName(space, 'deck'), { deck: 'deck', space, user })
const type = async (room: Awaited<ReturnType<typeof openRoom>>, text: string) => room.transact(document => document.getText('codemirror').insert(0, text))
/** Leaves a room and waits until the server has stored and unloaded it: the next test opens one of the same name. */
async function leave(room: Awaited<ReturnType<typeof openRoom>>) {
  const { name } = room.document!
  await room.disconnect({ unloadImmediately: false })
  await server().debouncer.executeNow(`onStoreDocument-${name}`)
  await vi.waitFor(() => expect(server().documents.has(name)).toBe(false))
}
const draftOf = async (space: number) => yDocUpdateToMarkdown((await db.inSpace(space).drafts.load('deck'))!)

beforeEach(async () => {
  fixture.inSpace = db.inSpace
  second = await db.addSpace()
  for (const account of [ANN, BOB, CID])
    await db.instance.accounts.upsertOnLogin(account)
  await publish(1, '# First')
  await publish(second, '# Second')
})

describe('the rooms of a deck of the same slug in two spaces', () => {
  it('hold, store and sign their own text', async () => {
    const [inFirst, inSecond] = [await openRoom(1, ANN), await openRoom(second, BOB)]
    await type(inFirst, 'one ')
    await type(inSecond, 'two ')

    await expect(withSpace(1, () => currentDraftText('deck'))).resolves.toBe('one # First')
    await expect(withSpace(second, () => currentDraftText('deck'))).resolves.toBe('two # Second')
    await leave(inFirst)
    await leave(inSecond)

    expect([await draftOf(1), await draftOf(second)]).toEqual(['one # First', 'two # Second'])
    expect((await db.inSpace(1).snapshots.list('deck')).map(snapshot => snapshot.authors)).toEqual([['ann']])
    expect((await db.inSpace(second).snapshots.list('deck')).map(snapshot => snapshot.authors)).toEqual([['bob']])
  })

  it('receive the writes of the server in their own space', async () => {
    const inFirst = await openRoom(1, ANN)
    await withSpace(second, () => writeDraftText('deck', '# Second, written', BOB))

    await expect(draftOf(second)).resolves.toBe('# Second, written')
    await expect(withSpace(1, () => currentDraftText('deck'))).resolves.toBe('# First')
    expect([withSpace(1, () => hasRoom('deck')), withSpace(second, () => hasRoom('deck'))]).toEqual([true, false])
    await leave(inFirst)
  })

  it('credit a snapshot to the editors of its space', async () => {
    const inFirst = await openRoom(1, ANN)
    await type(inFirst, 'one ')
    await withSpace(second, () => recordDraftSnapshot('deck', '# Kept', { by: BOB, force: true }))
    expect((await db.inSpace(second).snapshots.latest('deck'))?.raw).toBe('# Kept')
    expect((await db.inSpace(second).snapshots.list('deck'))[0]!.authors).toEqual(['bob'])
    await leave(inFirst)
  })

  it('credit a snapshot to the editors since the one before', async () => {
    const inSecond = await openRoom(second, BOB)
    await type(inSecond, 'two ')
    await withSpace(second, () => recordDraftSnapshot('deck', '# Kept', { by: BOB, force: true }))
    await withSpace(second, () => recordDraftSnapshot('deck', '# Kept again', { by: CID, force: true }))
    expect((await db.inSpace(second).snapshots.list('deck')).map(snapshot => snapshot.authors)).toEqual([['cid'], ['bob']])
    await leave(inSecond)
  })

  it('store a draft again in its space after a failure of the database', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const inSecond = await openRoom(second, BOB)
      await type(inSecond, 'two ')
      const { drafts } = db.inSpace(second)
      vi.spyOn(drafts, 'update').mockRejectedValueOnce(new Error('disk full'))
      fixture.inSpace = space => space === second ? { ...db.inSpace(space), drafts } : db.inSpace(space)
      await inSecond.disconnect({ unloadImmediately: false })
      await server().debouncer.executeNow(`onStoreDocument-${roomName(second, 'deck')}`)
      await expect(draftOf(second)).resolves.toBe('# Second')

      await vi.advanceTimersByTimeAsync(STORE_RETRY_MS)
      await vi.waitFor(async () => expect(await draftOf(second)).toBe('two # Second'))
      await vi.waitFor(() => expect(server().documents.has(roomName(second, 'deck'))).toBe(false))
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('are unloaded when the database refuses a write of the server', async () => {
    const { drafts } = db.inSpace(second)
    vi.spyOn(drafts, 'update').mockRejectedValueOnce(new Error('disk full'))
    fixture.inSpace = space => space === second ? { ...db.inSpace(space), drafts } : db.inSpace(space)
    await expect(withSpace(second, () => writeDraftText('deck', '# Refused'))).rejects.toThrow(/does not hold the text just written/)
    expect(withSpace(second, () => hasRoom('deck'))).toBe(false)
  })

  it('count as open while they load', async () => {
    const opening = openRoom(second, BOB)
    expect([withSpace(1, () => hasRoom('deck')), withSpace(second, () => hasRoom('deck'))]).toEqual([false, true])
    await expect(withSpace(second, () => followPublication('deck', '# Second', '# Second, published', { apply: true }))).resolves.toBe('updated')
    const inSecond = await opening
    expect(inSecond.document!.getText('codemirror').toString()).toBe('# Second, published')
    await leave(inSecond)
  })

  it('follow and announce a publication in the space that publishes', async () => {
    const [inFirst, inSecond] = [await openRoom(1, ANN), await openRoom(second, BOB)]
    const heard: string[] = []
    vi.spyOn(inFirst.document!, 'broadcastStateless').mockImplementation(() => void heard.push('first'))
    vi.spyOn(inSecond.document!, 'broadcastStateless').mockImplementation(() => void heard.push('second'))

    await publish(second, '# Second, published')
    await expect(withSpace(second, () => followPublication('deck', '# Second', '# Second, published', { apply: true }))).resolves.toBe('updated')
    withSpace(second, () => announcePublication('deck'))

    expect(inSecond.document!.getText('codemirror').toString()).toBe('# Second, published')
    expect(inFirst.document!.getText('codemirror').toString()).toBe('# First')
    expect(heard).toEqual(['second'])
    await leave(inFirst)
    await leave(inSecond)
  })

  it('keep the text of a room of another lineage in the history of its space', async () => {
    await leave(await openRoom(second, BOB))
    const foreign = new Y.Doc()
    foreign.getText('codemirror').insert(0, '# Foreign')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await server().configuration.onStoreDocument!({ documentName: roomName(second, 'deck'), document: Object.assign(foreign, { getConnections: () => [] }), lastContext: { deck: 'deck', space: second }, clientsCount: 1, lastTransactionOrigin: null, instance: server() } as any)
    vi.restoreAllMocks()

    expect((await db.inSpace(second).snapshots.latest('deck'))?.raw).toBe('# Foreign')
    expect(await db.inSpace(1).snapshots.latest('deck')).toBeNull()
    await expect(draftOf(second)).resolves.toBe('# Second')
  })

  it('are closed to a socket of the other space', async () => {
    const asks = (documentName: string, space: number) => server().configuration.onAuthenticate!({ documentName, context: { deck: 'deck', space } } as any)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(asks('deck', 1)).resolves.toBeUndefined()
    await expect(asks(`${second}/deck`, second)).resolves.toBeUndefined()
    await expect(asks('deck', second)).rejects.toThrow()
    await expect(asks(`${second}/deck`, 1)).rejects.toThrow()
    vi.restoreAllMocks()
  })
})

describe('the drafts that differ from the published version', () => {
  it('are compared for each space apart, whichever lists its decks meanwhile', async () => {
    await withSpace(1, () => useDbContent().writer.save({ slug: 'other', raw: '# Other', actor: 'unknown', accessFromText: true }))
    for (const [space, slug] of [[1, 'deck'], [1, 'other'], [second, 'deck']] as const)
      await withSpace(space, () => writeDraftText(slug, '# Changed'))
    const changed = async (space: number, slugs: string[]) => {
      const versions = await Promise.all(slugs.map(async slug => [slug, (await db.inSpace(space).content.publishedVersion(slug))!] as const))
      return [...await withSpace(space, () => unpublishedChanges(new Map(versions)))]
    }
    // The first space holds the comparison of `deck` when the second one lists its own, while it reads `other`.
    await changed(1, ['deck'])
    await expect(Promise.all([changed(second, ['deck']), changed(1, ['deck', 'other'])])).resolves.toEqual([['deck'], ['deck', 'other']])
  })
})

describe('the room of a deck of the first space', () => {
  it('has the slug of the deck for name, the one a tab opened before the spaces asks for', () => {
    expect(roomName(1, 'deck')).toBe('deck')
    expect(roomName(2, 'deck')).toBe('2/deck')
  })
})
