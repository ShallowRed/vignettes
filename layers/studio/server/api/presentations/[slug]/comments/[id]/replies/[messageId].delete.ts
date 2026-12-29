import type { CommentMessageDto } from '#shared/comments'
import { assertCanComment, assertCanDeleteCommentMessage } from '../../../../../../utils/access'
import { assertCommentWriteRateLimit, requireCommentDeckSlug, requirePositiveIntParam, toCommentMessageDto, useCommentStore } from '../../../../../../utils/comments'

/**
 * Delete a comment message, and its thread with the last one. `message` is what stays of a root message that has replies.
 * DELETE /api/presentations/:slug/comments/:id/replies/:messageId
 *
 * @throws {400} the slug or an id is invalid
 * @throws {404} the thread has no such message
 * @throws {429} the account made 60 comment actions in 10 minutes
 */
export default defineEventHandler(async (event): Promise<{ deleted: true, deletedThread: boolean, message: CommentMessageDto | null }> => {
  const slug = requireCommentDeckSlug(event)
  const threadId = requirePositiveIntParam(event, 'id')
  const messageId = requirePositiveIntParam(event, 'messageId')
  const ctx = await assertCanComment(event, slug)

  assertCommentWriteRateLimit(ctx.actor.id)

  const store = useCommentStore()
  const thread = await store.getThread(slug, threadId)
  const message = thread?.messages.find(item => item.id === messageId)
  if (!thread || !message || message.deletedAt)
    throw createError({ statusCode: 404, statusMessage: 'Comment message not found' })

  assertCanDeleteCommentMessage(ctx, message.authorUserId)

  const deleted = await store.deleteMessage(slug, threadId, messageId, new Date())
  if (!deleted)
    throw createError({ statusCode: 404, statusMessage: 'Comment message not found' })

  return { deleted: true, deletedThread: deleted.deletedThread, message: deleted.message && toCommentMessageDto(deleted.message, ctx) }
})
