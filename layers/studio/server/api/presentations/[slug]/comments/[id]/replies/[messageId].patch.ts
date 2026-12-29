import type { CommentMessageDto } from '#shared/comments'
import { EditCommentMessageSchema } from '#shared/comments'
import { assertCanComment, assertCanEditCommentMessage } from '../../../../../../utils/access'
import { assertCommentWriteRateLimit, requireCommentDeckSlug, requirePositiveIntParam, toCommentMessageDto, useCommentStore } from '../../../../../../utils/comments'

/**
 * Edit the text of a comment message written by the current actor.
 * PATCH /api/presentations/:slug/comments/:id/replies/:messageId
 *
 * @throws {400} the slug or an id is invalid, or the body is not `{ body }`
 * @throws {404} the thread has no such message
 * @throws {429} the account made 60 comment actions in 10 minutes
 */
export default defineEventHandler(async (event): Promise<CommentMessageDto> => {
  const slug = requireCommentDeckSlug(event)
  const threadId = requirePositiveIntParam(event, 'id')
  const messageId = requirePositiveIntParam(event, 'messageId')
  const ctx = await assertCanComment(event, slug)

  const parsed = EditCommentMessageSchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { body }' })

  assertCommentWriteRateLimit(ctx.actor.id)

  const store = useCommentStore()
  const thread = await store.getThread(slug, threadId)
  const message = thread?.messages.find(item => item.id === messageId)
  if (!thread || !message || message.deletedAt)
    throw createError({ statusCode: 404, statusMessage: 'Comment message not found' })

  assertCanEditCommentMessage(ctx, message.authorUserId)

  const updated = await store.editMessage(slug, threadId, messageId, parsed.data.body, new Date())
  if (!updated)
    throw createError({ statusCode: 404, statusMessage: 'Comment message not found' })

  return toCommentMessageDto(updated, ctx)
})
