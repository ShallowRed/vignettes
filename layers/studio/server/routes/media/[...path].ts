import { contentTypeOf } from '#shared/storage/content-types'
import { decideMediaAccess } from '../../utils/access'
import { readMedia } from '../../utils/media-store'
import { requestPathSegments } from '../../utils/request-path'

/**
 * `/media/<hash>.<ext>`: an uploaded image, for whoever may open a deck that
 * cites it (`decideMediaAccess`). A shared cache keeps it when all these decks
 * are public.
 */

export default defineEventHandler(async (event) => {
  const segments = requestPathSegments(event)
  const name = segments.join('/')

  // 404 rather than 403, which would tell which hashes exist.
  const access = await decideMediaAccess(event, name)
  if (!access.allowed)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const image = await readMedia(name)
  if (!image)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const { body, contentType } = image

  const resolvedType = contentType || contentTypeOf(name)
  setResponseHeader(event, 'Content-Type', resolvedType)
  setResponseHeader(event, 'Content-Length', body.byteLength)
  setResponseHeader(event, 'Cache-Control', access.public ? 'public, max-age=31536000, immutable' : 'private, max-age=31536000, immutable')
  // Uploaded files are user-supplied; the route rule of every response stops the
  // browser from sniffing them into an executable type. An SVG can embed inline
  // script: it is sandboxed, and downloaded when opened as a top-level document.
  // Inline <img> use is unaffected.
  if (resolvedType === 'image/svg+xml') {
    setResponseHeader(event, 'Content-Security-Policy', 'default-src \'none\'; style-src \'unsafe-inline\'; sandbox')
    setResponseHeader(event, 'Content-Disposition', 'attachment')
  }
  return body
})
