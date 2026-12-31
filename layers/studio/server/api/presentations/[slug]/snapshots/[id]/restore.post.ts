import { useSnapshotStore } from '../../../../../utils/collab'
import { restoreIntoDraft } from '../../../../../utils/restore'

/**
 * Restore a snapshot of the draft.
 * POST /api/presentations/:slug/snapshots/:id/restore
 *
 * @throws {429} `text-volume`: the account wrote too much text in a few minutes
 */
export default defineEventHandler(event => restoreIntoDraft(event, { name: 'Snapshot', load: useSnapshotStore().load }))
