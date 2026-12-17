import { assertCanComment, assertCanDeleteCommentMessage } from '../../../../../../utils/access'
import { assertCommentWriteRateLimit, requireCommentDeckSlug, requirePositiveIntParam, useCommentStore } from '../../../../../../utils/comments'

/**
 * Delete a comment message; deleting the root message deletes its whole thread.
 * DELETE /api/presentations/:slug/comments/:id/replies/:messageId
 */
export default defineEventHandler(async (event): Promise<{ deleted: true, deletedThread: boolean }> => {
  const slug = requireCommentDeckSlug(event)
  const threadId = requirePositiveIntParam(event, 'id')
  const messageId = requirePositiveIntParam(event, 'messageId')
  const ctx = await assertCanComment(event, slug)

  assertCommentWriteRateLimit(ctx.actor.id)

  const store = useCommentStore()
  const thread = await store.getThread(slug, threadId)
  const message = thread?.messages.find(item => item.id === messageId)
  if (!thread || !message)
    throw createError({ statusCode: 404, statusMessage: 'Comment message not found' })

  assertCanDeleteCommentMessage(ctx, message.authorUserId)

  const deleted = await store.deleteMessage(slug, threadId, messageId)
  if (!deleted)
    throw createError({ statusCode: 404, statusMessage: 'Comment message not found' })

  return { deleted: true, deletedThread: deleted.deletedThread }
})
