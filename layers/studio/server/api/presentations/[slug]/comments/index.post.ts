import type { CommentThreadDto } from '#shared/comments'
import { CreateCommentThreadSchema, MAX_THREADS_PER_DECK } from '#shared/comments'
import { assertCanComment } from '../../../../utils/access'
import { assertCommentWriteRateLimit, requireCommentDeckSlug, toCommentThreadDto, useCommentStore } from '../../../../utils/comments'
import { useDbContent } from '../../../../utils/sources'

/**
 * Create a comment thread anchored to a published version of a deck.
 * POST /api/presentations/:slug/comments
 *
 * @throws {400} the slug or the body is invalid, or the version is not one of the deck
 * @throws {404} the deck has no published version
 * @throws {409} `limit-reached`: the deck is at its limit of threads
 * @throws {429} the account made 60 comment actions in 10 minutes
 */
export default defineEventHandler(async (event): Promise<CommentThreadDto> => {
  const slug = requireCommentDeckSlug(event)
  const ctx = await assertCanComment(event, slug)

  const parsed = CreateCommentThreadSchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: `Invalid comment request: ${parsed.error.issues.map(issue => issue.path.join('.') || issue.message).join(', ')}` })

  assertCommentWriteRateLimit(ctx.actor.id)

  const store = useCommentStore()
  let versionId = parsed.data.versionId
  if (versionId === undefined) {
    const currentVersionId = await useDbContent().publishedVersion(slug)
    if (currentVersionId === null)
      throw createError({ statusCode: 404, statusMessage: 'Not found' })
    versionId = currentVersionId
  }

  const versionNumber = await store.versionNumberOf(slug, versionId)
  if (versionNumber === null)
    throw createError({ statusCode: 400, statusMessage: 'Unknown deck version' })

  const created = await store.createThread({
    deckSlug: slug,
    versionId,
    versionNumber,
    slideIndexH: parsed.data.slideIndexH,
    slideIndexV: parsed.data.slideIndexV,
    slideSlug: parsed.data.slideSlug ?? null,
    slideTitle: parsed.data.slideTitle ?? null,
    frameIndex: parsed.data.frameIndex ?? null,
    frameKind: parsed.data.frameKind ?? null,
    frameSrc: parsed.data.frameSrc ?? null,
    frameLabel: parsed.data.frameLabel ?? null,
    xRatio: parsed.data.xRatio ?? null,
    yRatio: parsed.data.yRatio ?? null,
    body: parsed.data.body,
    authorUserId: ctx.actor.id,
    authorLogin: ctx.actor.login,
    at: new Date(),
  }, MAX_THREADS_PER_DECK)

  if (!created.ok)
    throw createError({ statusCode: 409, statusMessage: 'Comment thread limit reached for this deck', data: { reason: created.reason } })

  setResponseStatus(event, 201)
  return toCommentThreadDto(created.thread, ctx)
})
