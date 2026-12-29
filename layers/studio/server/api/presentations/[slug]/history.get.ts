import type { HistoryEntry } from '#shared/presentations'
import { compareHistoryEntries } from '#shared/presentations'
import { assertCanEditDeck } from '../../../utils/access'
import { useSnapshotStore } from '../../../utils/collab'
import { useVersionHistory } from '../../../utils/sources'

/**
 * GET /api/presentations/:slug/history: the published versions of a deck and
 * the snapshots of its draft, newest first. It takes the right to edit, since a
 * former text may hold what the deck does not show.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug) {
    throw createError({ statusCode: 400, statusMessage: 'Missing slug' })
  }
  await assertCanEditDeck(event, slug)
  const [versions, snapshots] = await Promise.all([useVersionHistory().list(slug), useSnapshotStore().list(slug)])
  const entries: HistoryEntry[] = [
    ...versions,
    ...snapshots.map(s => ({ kind: 'snapshot' as const, id: s.id, at: s.createdAt, authors: s.authors, label: s.label, bytes: s.bytes })),
  ]
  entries.sort(compareHistoryEntries)
  return { entries }
})
