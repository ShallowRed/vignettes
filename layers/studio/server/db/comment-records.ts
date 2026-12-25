import type { StoredCommentMessage, StoredCommentThread } from './ports.ts'
import { readCommentFrameKind, readCommentStatus } from './stored-values.ts'

export interface CommentUserProfile {
  id: number
  login: string
  name: string | null
  avatarUrl: string | null
}

export interface CommentThreadRow {
  id: number
  deckSlug: string
  versionId: number
  versionNumber: number
  slideIndexH: number
  slideIndexV: number
  slideSlug: string | null
  slideTitle: string | null
  frameIndex: number | null
  frameKind: string | null
  frameSrc: string | null
  frameLabel: string | null
  xRatio: number | null
  yRatio: number | null
  status: string
  authorUserId: number | null
  authorLogin: string | null
  resolvedByUserId: number | null
  resolvedByLogin: string | null
  resolvedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface CommentMessageRow {
  id: number
  threadId: number
  body: string
  authorUserId: number | null
  authorLogin: string | null
  createdAt: Date
  updatedAt: Date
  editedAt: Date | null
  deletedAt: Date | null
}

export function referencedUserIds(threads: readonly CommentThreadRow[], messages: readonly CommentMessageRow[]): number[] {
  const ids = new Set<number>()
  for (const thread of threads) {
    if (thread.authorUserId !== null)
      ids.add(thread.authorUserId)
    if (thread.resolvedByUserId !== null)
      ids.add(thread.resolvedByUserId)
  }
  for (const message of messages) {
    if (message.authorUserId !== null)
      ids.add(message.authorUserId)
  }
  return [...ids]
}

export function hydrateCommentMessage(row: CommentMessageRow, profiles: ReadonlyMap<number, CommentUserProfile>): StoredCommentMessage {
  const profile = row.authorUserId !== null ? profiles.get(row.authorUserId) : undefined
  return {
    id: row.id,
    threadId: row.threadId,
    body: row.body,
    authorUserId: row.authorUserId,
    authorLogin: profile?.login ?? row.authorLogin,
    authorName: profile?.name ?? null,
    authorAvatarUrl: profile?.avatarUrl ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    editedAt: row.editedAt,
    deletedAt: row.deletedAt,
  }
}

/**
 * What the deletion of a message takes from the rows of its thread, in the order of their ids: the whole thread with
 * its last message, the text of a root message that has replies, or the row of a reply. Null without that message.
 */
export function deletionOf(rows: readonly Pick<CommentMessageRow, 'id' | 'deletedAt'>[], messageId: number): 'thread' | 'text' | 'row' | null {
  const left = rows.filter(row => row.deletedAt === null)
  if (!left.some(row => row.id === messageId))
    return null
  if (left.length === 1)
    return 'thread'
  return rows[0]?.id === messageId ? 'text' : 'row'
}

/** The values of a root message deleted under its replies. */
export function deletedMessageValues(at: Date) {
  return { body: '', authorUserId: null, authorLogin: null, updatedAt: at, editedAt: null, deletedAt: at }
}

export function hydrateCommentThreads(
  threads: readonly CommentThreadRow[],
  messages: readonly CommentMessageRow[],
  profiles: ReadonlyMap<number, CommentUserProfile>,
): StoredCommentThread[] {
  const byThread = new Map<number, StoredCommentMessage[]>()
  for (const row of messages) {
    const list = byThread.get(row.threadId) ?? []
    list.push(hydrateCommentMessage(row, profiles))
    byThread.set(row.threadId, list)
  }
  return threads.map((row) => {
    const author = row.authorUserId !== null ? profiles.get(row.authorUserId) : undefined
    const resolver = row.resolvedByUserId !== null ? profiles.get(row.resolvedByUserId) : undefined
    return {
      id: row.id,
      deckSlug: row.deckSlug,
      versionId: row.versionId,
      versionNumber: row.versionNumber,
      slideIndexH: row.slideIndexH,
      slideIndexV: row.slideIndexV,
      slideSlug: row.slideSlug,
      slideTitle: row.slideTitle,
      frameIndex: row.frameIndex,
      frameKind: readCommentFrameKind(row.frameKind),
      frameSrc: row.frameSrc,
      frameLabel: row.frameLabel,
      xRatio: row.xRatio,
      yRatio: row.yRatio,
      status: readCommentStatus(row.status),
      authorUserId: row.authorUserId,
      authorLogin: author?.login ?? row.authorLogin,
      resolvedByUserId: row.resolvedByUserId,
      resolvedByLogin: resolver?.login ?? row.resolvedByLogin,
      resolvedAt: row.resolvedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      messages: byThread.get(row.id) ?? [],
    }
  })
}
