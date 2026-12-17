import type { CommentThreadDto } from '#shared/comments'
import { UpdateCommentThreadSchema } from '#shared/comments'
import { assertCanComment, assertCanResolveComment } from '../../../../utils/access'
import { assertCommentWriteRateLimit, requireCommentDeckSlug, requirePositiveIntParam, toCommentThreadDto, useCommentStore } from '../../../../utils/comments'

/**
 * Resolve or reopen a comment thread.
 * PATCH /api/presentations/:slug/comments/:id
 */
export default defineEventHandler(async (event): Promise<CommentThreadDto> => {
  const slug = requireCommentDeckSlug(event)
  const threadId = requirePositiveIntParam(event, 'id')
  const ctx = await assertCanComment(event, slug)

  const parsed = UpdateCommentThreadSchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { status: open | resolved }' })

  assertCommentWriteRateLimit(ctx.actor.id)

  const store = useCommentStore()
  const thread = await store.getThread(slug, threadId)
  if (!thread)
    throw createError({ statusCode: 404, statusMessage: 'Comment thread not found' })

  assertCanResolveComment(ctx, thread.authorUserId)

  const resolvedBy = parsed.data.status === 'resolved'
    ? { userId: ctx.actor.id, login: ctx.actor.login }
    : null
  const updated = await store.setThreadStatus(slug, threadId, parsed.data.status, resolvedBy, new Date())
  if (!updated)
    throw createError({ statusCode: 404, statusMessage: 'Comment thread not found' })

  return toCommentThreadDto(updated, ctx)
})
