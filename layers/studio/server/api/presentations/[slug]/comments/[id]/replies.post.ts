import type { CommentMessageDto } from '#shared/comments'
import { CommentReplySchema, MAX_MESSAGES_PER_THREAD } from '#shared/comments'
import { assertCanComment } from '../../../../../utils/access'
import { assertCommentWriteRateLimit, requireCommentDeckSlug, requirePositiveIntParam, toCommentMessageDto, useCommentStore } from '../../../../../utils/comments'

/**
 * Append a reply to an existing comment thread.
 * POST /api/presentations/:slug/comments/:id/replies
 *
 * @throws {400} the slug or an id is invalid, or the body is not `{ body }`
 * @throws {404} the deck has no such thread
 * @throws {409} `limit-reached`: the thread is at its limit of messages
 * @throws {429} the account made 60 comment actions in 10 minutes
 */
export default defineEventHandler(async (event): Promise<CommentMessageDto> => {
  const slug = requireCommentDeckSlug(event)
  const threadId = requirePositiveIntParam(event, 'id')
  const ctx = await assertCanComment(event, slug)

  const parsed = CommentReplySchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { body }' })

  assertCommentWriteRateLimit(ctx.actor.id)

  const added = await useCommentStore().addMessage(slug, threadId, {
    body: parsed.data.body,
    authorUserId: ctx.actor.id,
    authorLogin: ctx.actor.login,
    at: new Date(),
  }, MAX_MESSAGES_PER_THREAD)

  if (!added.ok) {
    if (added.reason === 'not-found')
      throw createError({ statusCode: 404, statusMessage: 'Comment thread not found' })
    throw createError({ statusCode: 409, statusMessage: 'Reply limit reached for this comment thread', data: { reason: added.reason } })
  }

  setResponseStatus(event, 201)
  return toCommentMessageDto(added.message, ctx)
})
