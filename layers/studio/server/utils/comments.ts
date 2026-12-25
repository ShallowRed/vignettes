import type { CommentMessageDto, CommentThreadDto } from '#shared/comments'
import type { H3Event } from 'h3'
import type { CommentStore, StoredCommentMessage, StoredCommentThread } from '../db/ports'
import type { CommentContext } from './access'
import { canDeleteCommentMessage, canEditCommentMessage, canResolveComment } from '#shared/access'
import { parsePositiveIntParam } from '#shared/comments'
import { isDeckSlug } from '@vignettes/core/deck'
import { useStores } from './db'
import { hitRateLimit } from './rate-limit'

export const COMMENT_WRITES_PER_WINDOW = 60
export const COMMENT_WRITE_WINDOW_MS = 10 * 60 * 1000
/** The message of that refusal, which the command line reads (packages/cli/src/api.ts). */
export const TOO_MANY_COMMENT_WRITES = 'Too many comment actions, try again later'

/** The database-backed `CommentStore` port. */
export function useCommentStore(): CommentStore {
  return useStores().comments
}

/** Reads and validates the `:slug` router parameter of a comment route. */
export function requireCommentDeckSlug(event: H3Event): string {
  const slug = getRouterParam(event, 'slug')
  if (!slug || !isDeckSlug(slug))
    throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
  return slug
}

/** Reads and validates a positive 32-bit integer router parameter (`:id` or `:messageId`). */
export function requirePositiveIntParam(event: H3Event, name: string): number {
  const value = parsePositiveIntParam(getRouterParam(event, name))
  if (value === null)
    throw createError({ statusCode: 400, statusMessage: `Invalid ${name} parameter` })
  return value
}

/** Enforces the fixed-window write quota for comment mutations per account. */
export function assertCommentWriteRateLimit(userId: number): void {
  if (!hitRateLimit(`comment-write:${userId}`, COMMENT_WRITES_PER_WINDOW, COMMENT_WRITE_WINDOW_MS))
    throw createError({ statusCode: 429, statusMessage: TOO_MANY_COMMENT_WRITES })
}

/** Formats a stored comment message with server-computed action flags for the current actor. */
export function toCommentMessageDto(message: StoredCommentMessage, ctx: CommentContext): CommentMessageDto {
  return {
    id: message.id,
    threadId: message.threadId,
    body: message.body,
    authorLogin: message.authorLogin,
    authorName: message.authorName,
    authorAvatarUrl: message.authorAvatarUrl,
    createdAt: message.createdAt.toISOString(),
    updatedAt: message.updatedAt.toISOString(),
    editedAt: message.editedAt ? message.editedAt.toISOString() : null,
    deletedAt: message.deletedAt ? message.deletedAt.toISOString() : null,
    canEdit: canEditCommentMessage(ctx.actor, message.authorUserId, ctx.grant, ctx.meta.lifecycle),
    canDelete: !message.deletedAt && canDeleteCommentMessage(ctx.actor, message.authorUserId, ctx.grant, ctx.meta.lifecycle),
  }
}

/** Formats a stored comment thread with server-computed action flags for the current actor. */
export function toCommentThreadDto(thread: StoredCommentThread, ctx: CommentContext): CommentThreadDto {
  return {
    id: thread.id,
    deckSlug: thread.deckSlug,
    versionId: thread.versionId,
    versionNumber: thread.versionNumber,
    slideIndexH: thread.slideIndexH,
    slideIndexV: thread.slideIndexV,
    slideSlug: thread.slideSlug,
    slideTitle: thread.slideTitle,
    frameIndex: thread.frameIndex,
    frameKind: thread.frameKind,
    frameSrc: thread.frameSrc,
    frameLabel: thread.frameLabel,
    xRatio: thread.xRatio,
    yRatio: thread.yRatio,
    status: thread.status,
    authorLogin: thread.authorLogin,
    resolvedByLogin: thread.resolvedByLogin,
    resolvedAt: thread.resolvedAt ? thread.resolvedAt.toISOString() : null,
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
    canResolve: canResolveComment(ctx.actor, thread.authorUserId, ctx.grant, ctx.meta.lifecycle),
    messages: thread.messages.map(message => toCommentMessageDto(message, ctx)),
  }
}
