import type { CommentThreadDto } from '#shared/comments'
import { UpdateCommentThreadSchema } from '#shared/comments'
import { assertCanComment, assertCanResolveComment } from '../../../../utils/access'
import { assertCommentWriteRateLimit, requireCommentDeckSlug, requirePositiveIntParam, toCommentThreadDto, useCommentStore } from '../../../../utils/comments'
import { useDbContent } from '../../../../utils/sources'

/**
 * Update a comment thread: resolve/reopen (`status`) and/or reposition its anchor (`anchor`).
 * PATCH /api/presentations/:slug/comments/:id
 *
 * @throws {400} the slug or an id is invalid, or the body holds neither a status nor a valid anchor, or an unknown version
 * @throws {403} a personal token sends an anchor
 * @throws {404} the deck has no such thread, or is not published
 * @throws {429} the account made 60 comment actions in 10 minutes
 */
export default defineEventHandler(async (event): Promise<CommentThreadDto> => {
  const slug = requireCommentDeckSlug(event)
  const threadId = requirePositiveIntParam(event, 'id')
  const ctx = await assertCanComment(event, slug)

  const parsed = UpdateCommentThreadSchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must provide status and/or a valid anchor' })

  if (parsed.data.anchor && ctx.actor.token)
    throw createError({ statusCode: 403, statusMessage: 'Personal tokens can only change comment status' })

  assertCommentWriteRateLimit(ctx.actor.id)

  const store = useCommentStore()
  const thread = await store.getThread(slug, threadId)
  if (!thread)
    throw createError({ statusCode: 404, statusMessage: 'Comment thread not found' })

  assertCanResolveComment(ctx, thread.authorUserId)

  const now = new Date()
  let updated = thread

  if (parsed.data.anchor) {
    let versionId = parsed.data.versionId
    if (versionId === undefined) {
      const currentVersionId = await useDbContent().publishedVersion(slug)
      if (currentVersionId === null)
        throw createError({ statusCode: 404, statusMessage: 'Not found' })
      versionId = currentVersionId
    }
    const versionNumber = await store.versionNumberOf(slug, versionId)
    if (versionNumber === null)
      throw createError({ statusCode: 400, statusMessage: 'Unknown published version for this deck' })

    const moved = await store.moveThread(slug, threadId, {
      versionId,
      versionNumber,
      slideIndexH: parsed.data.anchor.slideIndexH,
      slideIndexV: parsed.data.anchor.slideIndexV,
      slideSlug: parsed.data.anchor.slideSlug ?? null,
      slideTitle: parsed.data.anchor.slideTitle ?? null,
      frameIndex: parsed.data.anchor.frameIndex ?? null,
      frameKind: parsed.data.anchor.frameKind ?? null,
      frameSrc: parsed.data.anchor.frameSrc ?? null,
      frameLabel: parsed.data.anchor.frameLabel ?? null,
      xRatio: parsed.data.anchor.xRatio ?? null,
      yRatio: parsed.data.anchor.yRatio ?? null,
      at: now,
    })
    if (!moved)
      throw createError({ statusCode: 404, statusMessage: 'Comment thread not found' })
    updated = moved
  }

  if (parsed.data.status !== undefined) {
    const resolvedBy = parsed.data.status === 'resolved'
      ? { userId: ctx.actor.id, login: ctx.actor.login }
      : null
    const toggled = await store.setThreadStatus(slug, threadId, parsed.data.status, resolvedBy, now)
    if (!toggled)
      throw createError({ statusCode: 404, statusMessage: 'Comment thread not found' })
    updated = toggled
  }

  return toCommentThreadDto(updated, ctx)
})
