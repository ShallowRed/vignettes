import type { DeckCommentsResponse } from '#shared/comments'
import { CommentListQuerySchema } from '#shared/comments'
import { assertCanReadComments } from '../../../../utils/access'
import { requireCommentDeckSlug, toCommentThreadDto, useCommentStore } from '../../../../utils/comments'
import { useDbContent } from '../../../../utils/sources'

/**
 * List the comment threads of a published deck, filtered by `?status=open|resolved|all`.
 * GET /api/presentations/:slug/comments
 *
 * The answer gives `currentVersionId` and `currentVersionNumber`, and on each
 * thread what the account may do: `canResolve`, `canEdit` and `canDelete`.
 *
 * @throws {400} the slug or the `status` filter is invalid
 */
export default defineEventHandler(async (event): Promise<DeckCommentsResponse> => {
  const slug = requireCommentDeckSlug(event)
  const ctx = await assertCanReadComments(event, slug)

  const query = getQuery(event)
  const parsed = CommentListQuerySchema.safeParse({ status: query.status })
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Invalid status filter' })

  const filter = parsed.data.status === 'all' ? undefined : { status: parsed.data.status }
  const currentVersionId = await useDbContent().publishedVersion(slug)
  const store = useCommentStore()
  const [currentVersionNumber, threads] = await Promise.all([
    currentVersionId !== null ? store.versionNumberOf(slug, currentVersionId) : Promise.resolve(null),
    store.listForDeck(slug, filter),
  ])

  setResponseHeader(event, 'cache-control', 'private, no-store')
  return {
    currentVersionId,
    currentVersionNumber,
    threads: threads.map(thread => toCommentThreadDto(thread, ctx)),
  }
})
