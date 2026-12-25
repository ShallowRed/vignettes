import type { CommentUserProfile } from '../comment-records.ts'
import type { CommentStore, StoredCommentThread } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { and, asc, count, eq, inArray, isNull, lte, ne } from 'drizzle-orm'
import { deletedMessageValues, deletionOf, hydrateCommentMessage, hydrateCommentThreads, referencedUserIds } from '../comment-records.ts'
import { commentMessages, commentThreads, decks, deckVersions, users } from './schema.ts'

/** PostgreSQL adapter for deck comment threads and messages. */
export function createCommentStore(db: PostgresDb): CommentStore {
  async function loadProfiles(conn: PostgresDb, ids: number[]): Promise<Map<number, CommentUserProfile>> {
    if (ids.length === 0)
      return new Map()
    const rows = await conn.select({ id: users.id, login: users.login, name: users.name, avatarUrl: users.avatarUrl })
      .from(users)
      .where(inArray(users.id, ids))
    return new Map(rows.map(row => [row.id, row]))
  }

  async function hydrateThread(conn: PostgresDb, threadRow: typeof commentThreads.$inferSelect): Promise<StoredCommentThread> {
    const messageRows = await conn.select().from(commentMessages).where(eq(commentMessages.threadId, threadRow.id)).orderBy(asc(commentMessages.id))
    const profiles = await loadProfiles(conn, referencedUserIds([threadRow], messageRows))
    const [hydrated] = hydrateCommentThreads([threadRow], messageRows, profiles)
    if (!hydrated)
      throw new Error('Failed to hydrate comment thread')
    return hydrated
  }

  async function findThread(slug: string, threadId: number): Promise<StoredCommentThread | null> {
    const [threadRow] = await db.select().from(commentThreads).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId)))
    return threadRow ? await hydrateThread(db, threadRow) : null
  }

  return {
    async listForDeck(slug, filter) {
      const condition = filter?.status
        ? and(eq(commentThreads.deckSlug, slug), eq(commentThreads.status, filter.status))
        : eq(commentThreads.deckSlug, slug)
      const threadRows = await db.select().from(commentThreads).where(condition).orderBy(asc(commentThreads.createdAt), asc(commentThreads.id))
      if (threadRows.length === 0)
        return []
      const threadIds = threadRows.map(row => row.id)
      const messageRows = await db.select().from(commentMessages).where(inArray(commentMessages.threadId, threadIds)).orderBy(asc(commentMessages.id))
      const profiles = await loadProfiles(db, referencedUserIds(threadRows, messageRows))
      return hydrateCommentThreads(threadRows, messageRows, profiles)
    },

    async getThread(slug, threadId) {
      return findThread(slug, threadId)
    },

    async createThread(input, limit) {
      return db.transaction(async (tx) => {
        await tx.select({ slug: decks.slug }).from(decks).where(eq(decks.slug, input.deckSlug)).for('update')
        const [existing] = await tx.select({ n: count() }).from(commentThreads).where(eq(commentThreads.deckSlug, input.deckSlug))
        if ((existing?.n ?? 0) >= limit)
          return { ok: false as const, reason: 'limit-reached' as const }

        const [threadRow] = await tx.insert(commentThreads).values({
          deckSlug: input.deckSlug,
          versionId: input.versionId,
          versionNumber: input.versionNumber,
          slideIndexH: input.slideIndexH,
          slideIndexV: input.slideIndexV,
          slideSlug: input.slideSlug,
          slideTitle: input.slideTitle,
          frameIndex: input.frameIndex,
          frameKind: input.frameKind,
          frameSrc: input.frameSrc,
          frameLabel: input.frameLabel,
          xRatio: input.xRatio,
          yRatio: input.yRatio,
          status: 'open',
          authorUserId: input.authorUserId,
          authorLogin: input.authorLogin,
          resolvedByUserId: null,
          resolvedByLogin: null,
          resolvedAt: null,
          createdAt: input.at,
          updatedAt: input.at,
        }).returning()
        if (!threadRow)
          throw new Error('Failed to insert comment thread')

        const [messageRow] = await tx.insert(commentMessages).values({
          threadId: threadRow.id,
          body: input.body,
          authorUserId: input.authorUserId,
          authorLogin: input.authorLogin,
          createdAt: input.at,
          updatedAt: input.at,
          editedAt: null,
        }).returning()
        if (!messageRow)
          throw new Error('Failed to insert root comment message')

        const profiles = await loadProfiles(tx, [input.authorUserId])
        const [hydrated] = hydrateCommentThreads([threadRow], [messageRow], profiles)
        if (!hydrated)
          throw new Error('Failed to hydrate created comment thread')
        return { ok: true as const, thread: hydrated }
      })
    },

    async setThreadStatus(slug, threadId, status, resolvedBy, at) {
      const [updated] = await db.update(commentThreads).set({
        status,
        resolvedByUserId: status === 'resolved' ? (resolvedBy?.userId ?? null) : null,
        resolvedByLogin: status === 'resolved' ? (resolvedBy?.login ?? null) : null,
        resolvedAt: status === 'resolved' ? at : null,
        updatedAt: at,
      }).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId), ne(commentThreads.status, status))).returning()
      return updated ? await hydrateThread(db, updated) : findThread(slug, threadId)
    },

    async moveThread(slug, threadId, input) {
      const [updated] = await db.update(commentThreads).set({
        versionId: input.versionId,
        versionNumber: input.versionNumber,
        slideIndexH: input.slideIndexH,
        slideIndexV: input.slideIndexV,
        slideSlug: input.slideSlug,
        slideTitle: input.slideTitle,
        frameIndex: input.frameIndex,
        frameKind: input.frameKind,
        frameSrc: input.frameSrc,
        frameLabel: input.frameLabel,
        xRatio: input.xRatio,
        yRatio: input.yRatio,
        updatedAt: input.at,
      }).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId))).returning()
      return updated ? await hydrateThread(db, updated) : null
    },

    async addMessage(slug, threadId, input, limit) {
      return db.transaction(async (tx) => {
        const [thread] = await tx.select({ id: commentThreads.id }).from(commentThreads).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId))).for('update')
        if (!thread)
          return { ok: false as const, reason: 'not-found' as const }

        const [existing] = await tx.select({ n: count() }).from(commentMessages).where(eq(commentMessages.threadId, threadId))
        if ((existing?.n ?? 0) >= limit)
          return { ok: false as const, reason: 'limit-reached' as const }

        const [row] = await tx.insert(commentMessages).values({
          threadId,
          body: input.body,
          authorUserId: input.authorUserId,
          authorLogin: input.authorLogin,
          createdAt: input.at,
          updatedAt: input.at,
          editedAt: null,
        }).returning()
        if (!row)
          throw new Error('Failed to insert comment message')
        await tx.update(commentThreads).set({ updatedAt: input.at }).where(eq(commentThreads.id, threadId))
        const profiles = await loadProfiles(tx, [input.authorUserId])
        return { ok: true as const, message: hydrateCommentMessage(row, profiles) }
      })
    },

    async editMessage(slug, threadId, messageId, body, at) {
      return db.transaction(async (tx) => {
        const [thread] = await tx.select({ id: commentThreads.id }).from(commentThreads).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId))).for('update')
        if (!thread)
          return null
        const [row] = await tx.update(commentMessages)
          .set({ body, updatedAt: at, editedAt: at })
          .where(and(eq(commentMessages.id, messageId), eq(commentMessages.threadId, threadId), isNull(commentMessages.deletedAt)))
          .returning()
        if (!row)
          return null
        await tx.update(commentThreads).set({ updatedAt: at }).where(eq(commentThreads.id, threadId))
        const profiles = await loadProfiles(tx, row.authorUserId !== null ? [row.authorUserId] : [])
        return hydrateCommentMessage(row, profiles)
      })
    },

    async deleteMessage(slug, threadId, messageId, at) {
      return db.transaction(async (tx) => {
        const [thread] = await tx.select({ id: commentThreads.id }).from(commentThreads).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId))).for('update')
        if (!thread)
          return null
        const rows = await tx.select({ id: commentMessages.id, deletedAt: commentMessages.deletedAt }).from(commentMessages).where(eq(commentMessages.threadId, threadId)).orderBy(asc(commentMessages.id))
        const deletion = deletionOf(rows, messageId)
        if (deletion === null)
          return null
        if (deletion === 'thread') {
          await tx.delete(commentMessages).where(eq(commentMessages.threadId, threadId))
          await tx.delete(commentThreads).where(eq(commentThreads.id, threadId))
          return { deletedThread: true, message: null }
        }
        const target = and(eq(commentMessages.id, messageId), eq(commentMessages.threadId, threadId))
        if (deletion === 'row') {
          await tx.delete(commentMessages).where(target)
          return { deletedThread: false, message: null }
        }
        const [row] = await tx.update(commentMessages).set(deletedMessageValues(at)).where(target).returning()
        return { deletedThread: false, message: row ? hydrateCommentMessage(row, new Map()) : null }
      })
    },

    async versionNumberOf(slug, versionId) {
      const [target] = await db.select({ id: deckVersions.id }).from(deckVersions).where(and(eq(deckVersions.deckSlug, slug), eq(deckVersions.id, versionId)))
      if (!target)
        return null
      const [row] = await db.select({ n: count() }).from(deckVersions).where(and(eq(deckVersions.deckSlug, slug), lte(deckVersions.id, versionId)))
      return row?.n ?? null
    },
  }
}
