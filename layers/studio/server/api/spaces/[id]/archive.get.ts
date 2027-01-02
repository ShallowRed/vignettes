import { hitRateLimit } from '../../../utils/rate-limit'
import { securityLog } from '../../../utils/security-log'
import { sendSpaceArchive, takeArchivePlace } from '../../../utils/space-export'
import { assertSpaceAddresses, downloadedSpaceOf } from '../../../utils/space-lifecycle'

const ARCHIVES_PER_ACCOUNT = 5
const WINDOW_MS = 10 * 60_000
const LATER = '/account?download=later'

/**
 * GET /api/spaces/:id/archive: a zip file of the decks of a space, trash included,
 * for one of its owners. A link of a page opens it: past its limits,
 * the browser goes to the page of the account, which says to try again.
 *
 * @throws {403} `space-suspended`: the operator suspended the space
 */
export default defineEventHandler(async (event) => {
  assertSpaceAddresses()
  const { space, account, login } = await downloadedSpaceOf(event)
  const release = takeArchivePlace(account)
  if (!release)
    return sendRedirect(event, LATER, 303)
  try {
    if (!hitRateLimit(`space-archive:${account}`, ARCHIVES_PER_ACCOUNT, WINDOW_MS))
      return await sendRedirect(event, LATER, 303)
    securityLog(event, 'space-download', { target: space.id }, login)
    setResponseHeader(event, 'Content-Type', 'application/zip')
    setResponseHeader(event, 'Content-Disposition', `attachment; filename="${space.slug}.zip"`)
    setResponseHeader(event, 'Cache-Control', 'no-store')
    // The response has begun: an error closes the connection, and only the log tells it.
    await sendSpaceArchive(space.id, getCookie(event, 'vignettes_locale'), event.node.res)
      .catch(error => useNitroApp().captureError(error as Error, { event, tags: ['space-archive'] }))
  }
  finally {
    release()
  }
})
