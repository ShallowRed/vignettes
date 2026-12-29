import { useSnapshotStore } from '../../../../../utils/collab'
import { restoreIntoDraft } from '../../../../../utils/restore'

/**
 * Restore a snapshot of the draft.
 * POST /api/presentations/:slug/snapshots/:id/restore
 *
 * @throws {400} the slug or the id is invalid
 * @throws {404} the deck has no such snapshot
 * @throws {503} the draft storage takes no write
 */
export default defineEventHandler(event => restoreIntoDraft(event, { name: 'Snapshot', load: useSnapshotStore().load }))
