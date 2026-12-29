import { hitRateLimit } from '../../../utils/rate-limit'
import { securityLog } from '../../../utils/security-log'
import { sendSpaceArchive, takeArchivePlace } from '../../../utils/space-export'
import { assertSpaceAddresses, closedSpaceOf } from '../../../utils/space-lifecycle'

const ARCHIVES_PER_ACCOUNT = 5
const WINDOW_MS = 10 * 60_000

/** GET /api/spaces/:id/archive: a zip file of the decks of a closed space, trash included, for one of its owners. */
export default defineEventHandler(async (event) => {
  assertSpaceAddresses()
  const { space, account, login } = await closedSpaceOf(event)
  const release = takeArchivePlace(account)
  if (typeof release === 'string')
    throw createError({ statusCode: release === 'account-busy' ? 429 : 503, statusMessage: 'Another archive is being written, try again later' })
  try {
    if (!hitRateLimit(`space-archive:${account}`, ARCHIVES_PER_ACCOUNT, WINDOW_MS))
      throw createError({ statusCode: 429, statusMessage: 'Too many archives, try again later' })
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
