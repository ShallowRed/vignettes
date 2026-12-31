import { authorOf, SnapshotRequestSchema } from '#shared/presentations'
import { assertCanEditDeck } from '../../../utils/access'
import { currentDraftText, recordDraftSnapshot, useDraftStore } from '../../../utils/collab'
import { countText } from '../../../utils/text-volume'

/**
 * Keep the draft as it is now, with a label. A labelled snapshot is kept out of
 * the hourly and daily pruning, up to MAX_LABELLED_SNAPSHOTS per deck.
 * POST /api/presentations/:slug/snapshots   body: { label? }
 *
 * @throws {429} `text-volume`: the account wrote too much text in a few minutes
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
  countText(editor, raw)
  const id = await recordDraftSnapshot(slug, raw, { by: authorOf(editor), force: true, label: body.data.label ?? null, whenFull: 'refuse' })
  return { ok: true, id }
})
