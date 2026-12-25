import type { CreateCommentThreadInput } from '../../layers/studio/server/db/ports'
import { describe, expect, it } from 'vitest'
import { copySqliteToPostgres } from '../../layers/studio/server/db/postgres/copy-from-sqlite'
import { sqliteStoresInSpace } from '../../layers/studio/server/db/sqlite/index'
import { ADAPTERS, freshPglite, freshSqlite, NOW, seedDeck, seedUser, sqliteRows, useAdapter } from './helpers/adapters'

const LATER = new Date(NOW.getTime() + 60_000)
const EVEN_LATER = new Date(NOW.getTime() + 120_000)
const IMG_SRC = '/media/0123456789abcdef0123456789abcdef.png'

function threadInput(versionId: number, over: Partial<CreateCommentThreadInput> = {}): CreateCommentThreadInput {
  return {
    deckSlug: 'offres',
    versionId,
    versionNumber: 1,
    slideIndexH: 1,
    slideIndexV: 1,
    slideSlug: 'etape-informations',
    slideTitle: 'Informations',
    frameIndex: 0,
    frameKind: 'image',
    frameSrc: IMG_SRC,
    frameLabel: 'Vue bureau',
    xRatio: 0.4,
    yRatio: 0.6,
    body: 'Rendre le champ intitulé obligatoire.',
    authorUserId: 1,
    authorLogin: 'alice',
    at: NOW,
    ...over,
  }
}

describe.each(ADAPTERS)('comment store ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const store = () => db.stores.comments

  async function seedDeckWithVersions() {
    await seedUser(db.rows, 1, 'alice', { name: 'Alice Martin', avatarUrl: 'https://example.com/a.png' })
    await seedUser(db.rows, 2, 'bob', { name: 'Bob Durand' })
    await seedDeck(db.rows, 'offres')
    await seedDeck(db.rows, 'autre')
    const [v1] = await db.rows.insert('deckVersions', { deckSlug: 'offres', raw: '# Offres v1', publishedBy: 'alice', publishedAt: NOW })
    const [v2] = await db.rows.insert('deckVersions', { deckSlug: 'offres', raw: '# Offres v2', publishedBy: 'alice', publishedAt: LATER })
    const [otherV1] = await db.rows.insert('deckVersions', { deckSlug: 'autre', raw: '# Autre', publishedBy: 'bob', publishedAt: NOW })
    if (!v1 || !v2 || !otherV1)
      throw new Error('Failed to seed deck versions')
    return { v1: v1.id, v2: v2.id, otherV1: otherV1.id }
  }

  it('creates threads with their root message, lists by status and computes version numbers', async () => {
    const { v1, v2, otherV1 } = await seedDeckWithVersions()

    expect(await store().versionNumberOf('offres', v1)).toBe(1)
    expect(await store().versionNumberOf('offres', v2)).toBe(2)
    expect(await store().versionNumberOf('offres', otherV1)).toBeNull()
    expect(await store().versionNumberOf('autre', otherV1)).toBe(1)

    const created = await store().createThread(threadInput(v1), 500)
    expect(created.ok).toBe(true)
    if (!created.ok)
      return

    expect(created.thread.status).toBe('open')
    expect(created.thread.authorLogin).toBe('alice')
    expect(created.thread.messages).toHaveLength(1)
    expect(created.thread.messages[0]).toMatchObject({
      body: 'Rendre le champ intitulé obligatoire.',
      authorUserId: 1,
      authorLogin: 'alice',
      authorName: 'Alice Martin',
      authorAvatarUrl: 'https://example.com/a.png',
      editedAt: null,
    })

    const resolved = await store().setThreadStatus('offres', created.thread.id, 'resolved', { userId: 2, login: 'bob' }, LATER)
    expect(resolved?.status).toBe('resolved')
    expect(resolved?.resolvedByLogin).toBe('bob')
    expect(resolved?.resolvedAt).toEqual(LATER)

    const again = await store().setThreadStatus('offres', created.thread.id, 'resolved', { userId: 1, login: 'alice' }, EVEN_LATER)
    expect(again).toEqual(resolved)

    expect(await store().listForDeck('offres', { status: 'open' })).toHaveLength(0)
    expect(await store().listForDeck('offres', { status: 'resolved' })).toHaveLength(1)

    const reopened = await store().setThreadStatus('offres', created.thread.id, 'open', null, LATER)
    expect(reopened?.status).toBe('open')
    expect(reopened?.resolvedByUserId).toBeNull()
    expect(reopened?.resolvedByLogin).toBeNull()
    expect(reopened?.resolvedAt).toBeNull()
  })

  it('enforces atomic thread and message limits, and edits messages', async () => {
    const { v1 } = await seedDeckWithVersions()

    const first = await store().createThread(threadInput(v1), 1)
    expect(first.ok).toBe(true)
    if (!first.ok)
      return

    const blockedThread = await store().createThread(threadInput(v1, { body: 'Second thread' }), 1)
    expect(blockedThread).toEqual({ ok: false, reason: 'limit-reached' })

    const reply = await store().addMessage('offres', first.thread.id, {
      body: 'Fait dans le commit abc.',
      authorUserId: 2,
      authorLogin: 'bob',
      at: LATER,
    }, 2)
    expect(reply.ok).toBe(true)
    if (!reply.ok)
      return
    expect((await store().getThread('offres', first.thread.id))?.updatedAt).toEqual(LATER)

    const blockedReply = await store().addMessage('offres', first.thread.id, {
      body: 'Third message',
      authorUserId: 1,
      authorLogin: 'alice',
      at: NOW,
    }, 2)
    expect(blockedReply).toEqual({ ok: false, reason: 'limit-reached' })

    const edited = await store().editMessage('offres', first.thread.id, reply.message.id, 'Corrigé dans le commit def.', EVEN_LATER)
    expect(edited?.body).toBe('Corrigé dans le commit def.')
    expect(edited?.editedAt).toEqual(EVEN_LATER)
    expect((await store().getThread('offres', first.thread.id))?.updatedAt).toEqual(EVEN_LATER)
  })

  it('keeps the replies of a deleted root message, without its text and its author, until the last one goes', async () => {
    const { v1 } = await seedDeckWithVersions()
    const created = await store().createThread(threadInput(v1), 500)
    if (!created.ok)
      throw new Error('Expected a thread')
    const { id: threadId, messages: [root] } = created.thread
    // The replies carry the time of the root message: the smallest id designates it.
    const reply = async (body: string) => {
      const added = await store().addMessage('offres', threadId, { body, authorUserId: 2, authorLogin: 'bob', at: NOW }, 10)
      if (!added.ok)
        throw new Error('Expected a reply')
      return added.message
    }
    const first = await reply('First reply')
    const second = await reply('Second reply')

    const deletion = await store().deleteMessage('offres', threadId, root!.id, LATER)
    const left = { id: root!.id, body: '', authorUserId: null, authorLogin: null, authorName: null, editedAt: null, deletedAt: LATER }
    expect(deletion).toEqual({ deletedThread: false, message: expect.objectContaining(left) })
    expect((await store().getThread('offres', threadId))?.messages).toEqual([
      expect.objectContaining(left),
      expect.objectContaining({ body: 'First reply', authorLogin: 'bob', deletedAt: null }),
      expect.objectContaining({ body: 'Second reply', authorLogin: 'bob', deletedAt: null }),
    ])
    expect((await store().getThread('offres', threadId))?.authorUserId).toBe(1)
    expect(await store().editMessage('offres', threadId, root!.id, 'Back', EVEN_LATER)).toBeNull()
    expect(await store().deleteMessage('offres', threadId, root!.id, EVEN_LATER)).toBeNull()

    expect(await store().deleteMessage('offres', threadId, first.id, EVEN_LATER)).toEqual({ deletedThread: false, message: null })
    expect((await store().getThread('offres', threadId))?.messages.map(message => message.id)).toEqual([root!.id, second.id])
    expect(await store().deleteMessage('offres', threadId, second.id, EVEN_LATER)).toEqual({ deletedThread: true, message: null })
    expect(await store().getThread('offres', threadId)).toBeNull()
    expect(await db.rows.select('commentMessages')).toEqual([])
  })

  it('deletes the thread with a root message that has no reply', async () => {
    const { v1 } = await seedDeckWithVersions()
    const created = await store().createThread(threadInput(v1), 500)
    if (!created.ok)
      throw new Error('Expected a thread')
    expect(await store().deleteMessage('offres', created.thread.id, created.thread.messages[0]!.id, LATER)).toEqual({ deletedThread: true, message: null })
    expect(await store().getThread('offres', created.thread.id)).toBeNull()
  })

  it('reflects OAuth login renames, clears author/resolver identity on user removal and cascades on deck purge', async () => {
    const { v1 } = await seedDeckWithVersions()

    const created = await store().createThread(threadInput(v1), 500)
    expect(created.ok).toBe(true)
    if (!created.ok)
      return

    await store().setThreadStatus('offres', created.thread.id, 'resolved', { userId: 2, login: 'bob' }, LATER)

    // OAuth login rename updates hydrated author and resolver logins from users table
    await db.rows.update('users', { login: 'alice-renamed' }, { id: 1 })
    await db.rows.update('users', { login: 'bob-renamed' }, { id: 2 })
    const renamed = await store().getThread('offres', created.thread.id)
    expect(renamed?.authorLogin).toBe('alice-renamed')
    expect(renamed?.resolvedByLogin).toBe('bob-renamed')
    expect(renamed?.messages[0]?.authorLogin).toBe('alice-renamed')

    // Removing user 1 and user 2 succeeds and clears identity fields to null
    expect(await db.instance.accounts.remove(1)).toBe(true)
    expect(await db.instance.accounts.remove(2)).toBe(true)
    const anonymized = await store().getThread('offres', created.thread.id)
    expect(anonymized?.authorUserId).toBeNull()
    expect(anonymized?.authorLogin).toBeNull()
    expect(anonymized?.resolvedByUserId).toBeNull()
    expect(anonymized?.resolvedByLogin).toBeNull()
    expect(anonymized?.messages[0]?.authorUserId).toBeNull()
    expect(anonymized?.messages[0]?.authorLogin).toBeNull()

    // Purging the deck removes comment rows cleanly without FK errors
    await db.stores.deckMeta.purge('offres')
    expect(await store().listForDeck('offres')).toEqual([])
  })

  it('leaves the other threads, authors and decks as they are', async () => {
    const { v1, v2, otherV1 } = await seedDeckWithVersions()
    const create = async (over: Partial<CreateCommentThreadInput>) => {
      const created = await store().createThread(threadInput(v1, over), 500)
      if (!created.ok)
        throw new Error('Failed to create a thread')
      return created.thread
    }
    const thread = await create({ body: 'Alice' })
    const neighbour = await create({ body: 'Bob', authorUserId: 2, authorLogin: 'bob' })
    await create({ deckSlug: 'autre', versionId: otherV1, body: 'Bob, on the other deck', authorUserId: 2, authorLogin: 'bob' })
    const others = async () => [
      ...(await store().listForDeck('offres')).filter(({ id }) => id !== thread.id),
      ...await store().listForDeck('autre'),
    ]
    const before = await others()
    expect(before.map(({ messages }) => messages[0]?.authorName)).toEqual(['Bob Durand', 'Bob Durand'])

    await store().setThreadStatus('offres', thread.id, 'resolved', { userId: 1, login: 'alice' }, LATER)
    const { deckSlug: _, body: __, authorUserId: ___, authorLogin: ____, ...anchor } = threadInput(v2, { versionNumber: 2, xRatio: 0.1, yRatio: 0.1, at: LATER })
    await store().moveThread('offres', thread.id, anchor)
    const reply = await store().addMessage('offres', thread.id, { body: 'Reply', authorUserId: 1, authorLogin: 'alice', at: LATER }, 10)
    await store().editMessage('offres', thread.id, thread.messages[0]!.id, 'Edited', LATER)
    if (reply.ok)
      await store().deleteMessage('offres', thread.id, reply.message.id)
    await db.instance.accounts.remove(1)
    expect(await others()).toEqual(before)

    await store().deleteMessage('offres', thread.id, thread.messages[0]!.id)
    expect((await store().listForDeck('offres')).map(({ id }) => id)).toEqual([neighbour.id])
    await db.stores.deckMeta.purge('offres')
    expect(await store().listForDeck('offres')).toEqual([])
    expect(await others()).toEqual(before.slice(1))
  })

  it('fails closed on invalid stored status and frameKind values', async () => {
    const { v1 } = await seedDeckWithVersions()
    const created = await store().createThread(threadInput(v1), 500)
    expect(created.ok).toBe(true)
    if (!created.ok)
      return

    await db.rows.update('commentThreads', { status: 'corrupted', frameKind: 'video' }, { id: created.thread.id })
    const fetched = await store().getThread('offres', created.thread.id)
    expect(fetched?.status).toBe('open')
    expect(fetched?.frameKind).toBeNull()
  })

  it('isolates threads by deck slug, orders listForDeck by (createdAt, id) and cascades on project purge', async () => {
    const { v1 } = await seedDeckWithVersions()
    await db.rows.insert('projects', { slug: 'demos', title: 'Démos', order: 0, createdAt: NOW, updatedAt: NOW })
    await db.rows.update('decks', { project: 'demos' }, { slug: 'offres' })

    const secondLater = await store().createThread(threadInput(v1, { body: 'Later', at: LATER }), 500)
    const firstSameTime = await store().createThread(threadInput(v1, { body: 'First at NOW', at: NOW }), 500)
    const secondSameTime = await store().createThread(threadInput(v1, { body: 'Second at NOW', at: NOW }), 500)
    expect(secondLater.ok && firstSameTime.ok && secondSameTime.ok).toBe(true)
    if (!secondLater.ok || !firstSameTime.ok || !secondSameTime.ok)
      return

    expect((await store().listForDeck('offres')).map(t => t.id)).toEqual([
      firstSameTime.thread.id,
      secondSameTime.thread.id,
      secondLater.thread.id,
    ])

    const targetId = firstSameTime.thread.id
    const rootMsgId = firstSameTime.thread.messages[0]?.id ?? 0
    const otherThreadId = secondSameTime.thread.id
    expect(await store().getThread('autre', targetId)).toBeNull()
    expect(await store().setThreadStatus('autre', targetId, 'resolved', { userId: 1, login: 'alice' }, LATER)).toBeNull()
    expect(await store().addMessage('autre', targetId, { body: 'Cross deck', authorUserId: 1, authorLogin: 'alice', at: LATER }, 10)).toEqual({ ok: false, reason: 'not-found' })
    expect(await store().editMessage('autre', targetId, rootMsgId, 'Cross deck edit', LATER)).toBeNull()
    expect(await store().deleteMessage('autre', targetId, rootMsgId)).toBeNull()
    expect(await store().editMessage('offres', otherThreadId, rootMsgId, 'Cross thread edit', LATER)).toBeNull()
    expect(await store().deleteMessage('offres', otherThreadId, rootMsgId)).toBeNull()

    await db.stores.projects.softDelete('demos')
    await db.stores.projects.purge('demos')
    expect(await store().listForDeck('offres')).toEqual([])
  })

  it('moves a thread anchor across slide, frame and version, and returns null for unknown deck or thread', async () => {
    const { v1, v2 } = await seedDeckWithVersions()
    const created = await store().createThread(threadInput(v1, { xRatio: 0.2, yRatio: 0.3 }), 500)
    expect(created.ok).toBe(true)
    if (!created.ok)
      return

    const moved = await store().moveThread('offres', created.thread.id, {
      versionId: v2,
      versionNumber: 2,
      slideIndexH: 1,
      slideIndexV: 0,
      slideSlug: 'details',
      slideTitle: 'Détails',
      frameIndex: null,
      frameKind: null,
      frameSrc: null,
      frameLabel: null,
      xRatio: 0.72,
      yRatio: 0.44,
      at: LATER,
    })
    expect(moved).toMatchObject({
      id: created.thread.id,
      versionId: v2,
      versionNumber: 2,
      slideIndexH: 1,
      slideIndexV: 0,
      slideSlug: 'details',
      slideTitle: 'Détails',
      frameIndex: null,
      frameKind: null,
      frameSrc: null,
      frameLabel: null,
      xRatio: 0.72,
      yRatio: 0.44,
    })
    expect(moved?.messages).toHaveLength(1)
    expect(await store().moveThread('autre', created.thread.id, {
      versionId: v2,
      versionNumber: 2,
      slideIndexH: 0,
      slideIndexV: 0,
      slideSlug: null,
      slideTitle: null,
      frameIndex: null,
      frameKind: null,
      frameSrc: null,
      frameLabel: null,
      xRatio: 0.5,
      yRatio: 0.5,
      at: LATER,
    })).toBeNull()
  })
})

describe('copySqliteToPostgres for comments', () => {
  it('copies comment threads, messages and advances their sequences', async () => {
    const sqlite = freshSqlite()
    const sqliteStores = sqliteStoresInSpace(sqlite, 1)
    const { db: pg, inSpace: pgInSpace, close } = await freshPglite()
    try {
      const pgStores = pgInSpace(1)
      const rows = sqliteRows(sqlite)
      await seedUser(rows, 1, 'alice', { name: 'Alice' })
      await seedDeck(rows, 'offres', { title: 'Offres' })
      const [version] = await rows.insert('deckVersions', { deckSlug: 'offres', raw: '# Offres', publishedBy: 'alice', publishedAt: NOW })
      expect(version).toBeDefined()
      if (!version)
        return

      const created = await sqliteStores.comments.createThread(threadInput(version.id), 500)
      expect(created.ok).toBe(true)
      if (!created.ok)
        return
      await sqliteStores.comments.addMessage('offres', created.thread.id, {
        body: 'Réponse copiée.',
        authorUserId: 1,
        authorLogin: 'alice',
        at: LATER,
      }, 100)

      const copied = await copySqliteToPostgres(sqlite, pg)
      expect(copied.comment_threads).toBe(1)
      expect(copied.comment_messages).toBe(2)

      const listed = await pgStores.comments.listForDeck('offres')
      expect(listed).toHaveLength(1)
      expect(listed[0]?.messages).toHaveLength(2)

      // Next insert in Postgres uses an id past the copied sequence
      const next = await pgStores.comments.createThread(threadInput(version.id, { body: 'Nouveau fil PG' }), 500)
      expect(next.ok).toBe(true)
      if (next.ok)
        expect(next.thread.id).toBeGreaterThan(created.thread.id)
    }
    finally {
      sqlite.$client.close()
      await close()
    }
  }, 30_000)
})
