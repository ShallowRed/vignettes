import { restoreIntoDraft } from '../../../../../utils/restore'
import { useVersionHistory } from '../../../../../utils/sources'

/**
 * Restore a published version into the draft.
 * POST /api/presentations/:slug/versions/:id/restore
 *
 * @throws {400} the slug or the id is invalid
 * @throws {404} the deck has no such version
 * @throws {503} the draft storage takes no write
 */
export default defineEventHandler(event => restoreIntoDraft(event, { name: 'Version', load: useVersionHistory().load }))
