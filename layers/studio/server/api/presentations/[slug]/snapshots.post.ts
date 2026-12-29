import { SnapshotRequestSchema } from '#shared/presentations'
import { assertCanEditDeck } from '../../../utils/access'
import { currentDraftText, recordDraftSnapshot, useDraftStore } from '../../../utils/collab'

/**
 * Keep the draft as it is now, with a label. A labelled snapshot is kept out of
 * the hourly and daily pruning, up to MAX_LABELLED_SNAPSHOTS per deck.
 * POST /api/presentations/:slug/snapshots   body: { label? }
 *
 * @throws {400} the slug is missing, or the body is invalid
 * @throws {404} the deck has no draft
 * @throws {503} the draft storage takes no write
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug) {
    throw createError({ statusCode: 400, statusMessage: 'Missing slug' })
  }
  const editor = await assertCanEditDeck(event, slug)
  if (!useDraftStore().isWritable()) {
    throw createError({ statusCode: 503, statusMessage: 'Draft storage is unavailable on this deployment' })
  }
  const body = SnapshotRequestSchema.safeParse(await readBody(event))
  if (!body.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid body' })
  }
  const raw = await currentDraftText(slug)
  if (raw === null) {
    throw createError({ statusCode: 404, statusMessage: 'No draft to keep' })
  }
  const id = await recordDraftSnapshot(slug, raw, { by: editor.login, force: true, label: body.data.label ?? null })
  return { ok: true, id }
})
