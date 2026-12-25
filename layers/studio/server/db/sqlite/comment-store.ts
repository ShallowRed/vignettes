import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { CommentUserProfile } from '../comment-records.ts'
import type { CommentStore, StoredCommentThread } from '../ports.ts'
import { and, asc, count, eq, inArray, isNull, lte, ne } from 'drizzle-orm'
import { deletedMessageValues, deletionOf, hydrateCommentMessage, hydrateCommentThreads, referencedUserIds } from '../comment-records.ts'
import { commentMessages, commentThreads, deckVersions, users } from './schema.ts'

type Db = BetterSQLite3Database<Record<string, unknown>>

/** SQLite adapter for deck comment threads and messages. */
export function createCommentStore(db: Db): CommentStore {
  function loadProfiles(ids: number[]): Map<number, CommentUserProfile> {
    if (ids.length === 0)
      return new Map()
    const rows = db.select({ id: users.id, login: users.login, name: users.name, avatarUrl: users.avatarUrl })
      .from(users)
      .where(inArray(users.id, ids))
      .all()
    return new Map(rows.map(row => [row.id, row]))
  }

  function hydrateThread(threadRow: typeof commentThreads.$inferSelect): StoredCommentThread {
    const messageRows = db.select().from(commentMessages).where(eq(commentMessages.threadId, threadRow.id)).orderBy(asc(commentMessages.id)).all()
    const profiles = loadProfiles(referencedUserIds([threadRow], messageRows))
    const [hydrated] = hydrateCommentThreads([threadRow], messageRows, profiles)
    if (!hydrated)
      throw new Error('Failed to hydrate comment thread')
    return hydrated
  }

  function findThread(slug: string, threadId: number): StoredCommentThread | null {
    const threadRow = db.select().from(commentThreads).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId))).get()
    return threadRow ? hydrateThread(threadRow) : null
  }

  return {
    async listForDeck(slug, filter) {
      const condition = filter?.status
        ? and(eq(commentThreads.deckSlug, slug), eq(commentThreads.status, filter.status))
        : eq(commentThreads.deckSlug, slug)
      const threadRows = db.select().from(commentThreads).where(condition).orderBy(asc(commentThreads.createdAt), asc(commentThreads.id)).all()
      if (threadRows.length === 0)
        return []
      const threadIds = threadRows.map(row => row.id)
      const messageRows = db.select().from(commentMessages).where(inArray(commentMessages.threadId, threadIds)).orderBy(asc(commentMessages.id)).all()
      const profiles = loadProfiles(referencedUserIds(threadRows, messageRows))
      return hydrateCommentThreads(threadRows, messageRows, profiles)
    },

    async getThread(slug, threadId) {
      return findThread(slug, threadId)
    },

    async createThread(input, limit) {
      return db.transaction((tx) => {
        const existing = tx.select({ n: count() }).from(commentThreads).where(eq(commentThreads.deckSlug, input.deckSlug)).get()
        if ((existing?.n ?? 0) >= limit)
          return { ok: false as const, reason: 'limit-reached' as const }

        const threadRow = tx.insert(commentThreads).values({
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
        }).returning().get()
        if (!threadRow)
          throw new Error('Failed to insert comment thread')

        const messageRow = tx.insert(commentMessages).values({
          threadId: threadRow.id,
          body: input.body,
          authorUserId: input.authorUserId,
          authorLogin: input.authorLogin,
          createdAt: input.at,
          updatedAt: input.at,
          editedAt: null,
        }).returning().get()
        if (!messageRow)
          throw new Error('Failed to insert root comment message')

        const profiles = loadProfiles([input.authorUserId])
        const [hydrated] = hydrateCommentThreads([threadRow], [messageRow], profiles)
        if (!hydrated)
          throw new Error('Failed to hydrate created comment thread')
        return { ok: true as const, thread: hydrated }
      })
    },

    async setThreadStatus(slug, threadId, status, resolvedBy, at) {
      const updated = db.update(commentThreads).set({
        status,
        resolvedByUserId: status === 'resolved' ? (resolvedBy?.userId ?? null) : null,
        resolvedByLogin: status === 'resolved' ? (resolvedBy?.login ?? null) : null,
        resolvedAt: status === 'resolved' ? at : null,
        updatedAt: at,
      }).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId), ne(commentThreads.status, status))).returning().get()
      return updated ? hydrateThread(updated) : findThread(slug, threadId)
    },

    async moveThread(slug, threadId, input) {
      const updated = db.update(commentThreads).set({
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
      }).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId))).returning().get()
      return updated ? hydrateThread(updated) : null
    },

    async addMessage(slug, threadId, input, limit) {
      return db.transaction((tx) => {
        const thread = tx.select({ id: commentThreads.id }).from(commentThreads).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId))).get()
        if (!thread)
          return { ok: false as const, reason: 'not-found' as const }

        const existing = tx.select({ n: count() }).from(commentMessages).where(eq(commentMessages.threadId, threadId)).get()
        if ((existing?.n ?? 0) >= limit)
          return { ok: false as const, reason: 'limit-reached' as const }

        const row = tx.insert(commentMessages).values({
          threadId,
          body: input.body,
          authorUserId: input.authorUserId,
          authorLogin: input.authorLogin,
          createdAt: input.at,
          updatedAt: input.at,
          editedAt: null,
        }).returning().get()
        if (!row)
          throw new Error('Failed to insert comment message')
        tx.update(commentThreads).set({ updatedAt: input.at }).where(eq(commentThreads.id, threadId)).run()
        const profiles = loadProfiles([input.authorUserId])
        return { ok: true as const, message: hydrateCommentMessage(row, profiles) }
      })
    },

    async editMessage(slug, threadId, messageId, body, at) {
      return db.transaction((tx) => {
        const thread = tx.select({ id: commentThreads.id }).from(commentThreads).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId))).get()
        if (!thread)
          return null
        const row = tx.update(commentMessages)
          .set({ body, updatedAt: at, editedAt: at })
          .where(and(eq(commentMessages.id, messageId), eq(commentMessages.threadId, threadId), isNull(commentMessages.deletedAt)))
          .returning()
          .get()
        if (!row)
          return null
        tx.update(commentThreads).set({ updatedAt: at }).where(eq(commentThreads.id, threadId)).run()
        const profiles = loadProfiles(row.authorUserId !== null ? [row.authorUserId] : [])
        return hydrateCommentMessage(row, profiles)
      })
    },

    async deleteMessage(slug, threadId, messageId, at) {
      return db.transaction((tx) => {
        const thread = tx.select({ id: commentThreads.id }).from(commentThreads).where(and(eq(commentThreads.deckSlug, slug), eq(commentThreads.id, threadId))).get()
        if (!thread)
          return null
        const rows = tx.select({ id: commentMessages.id, deletedAt: commentMessages.deletedAt }).from(commentMessages).where(eq(commentMessages.threadId, threadId)).orderBy(asc(commentMessages.id)).all()
        const deletion = deletionOf(rows, messageId)
        if (deletion === null)
          return null
        if (deletion === 'thread') {
          tx.delete(commentMessages).where(eq(commentMessages.threadId, threadId)).run()
          tx.delete(commentThreads).where(eq(commentThreads.id, threadId)).run()
          return { deletedThread: true, message: null }
        }
        const target = and(eq(commentMessages.id, messageId), eq(commentMessages.threadId, threadId))
        if (deletion === 'row') {
          tx.delete(commentMessages).where(target).run()
          return { deletedThread: false, message: null }
        }
        const row = tx.update(commentMessages).set(deletedMessageValues(at)).where(target).returning().get()
        return { deletedThread: false, message: row ? hydrateCommentMessage(row, new Map()) : null }
      })
    },

    async versionNumberOf(slug, versionId) {
      const target = db.select({ id: deckVersions.id }).from(deckVersions).where(and(eq(deckVersions.deckSlug, slug), eq(deckVersions.id, versionId))).get()
      if (!target)
        return null
      const row = db.select({ n: count() }).from(deckVersions).where(and(eq(deckVersions.deckSlug, slug), lte(deckVersions.id, versionId))).get()
      return row?.n ?? null
    },
  }
}
