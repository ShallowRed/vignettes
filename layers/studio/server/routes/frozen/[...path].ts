import { Buffer } from 'node:buffer'
import { extname } from 'node:path'
import { contentTypeOf } from '#shared/storage/content-types'
import { PUBLICATION_MARK } from '#shared/storage/static-s3'
import { isDeckSlug } from '@vignettes/core/deck'
import { BUNDLE_STORYBOOK_DIR } from '@vignettes/freeze/descriptor'
import { gateDeckAccess, gateOptionsOf } from '../../utils/access'
import { readBundleFile, readPublicationBase } from '../../utils/frozen-bundle'
import { withStaticBase } from '../../utils/frozen-page'
import { withPreviewImage } from '../../utils/frozen-preview'
import { requestPathSegments } from '../../utils/request-path'
import { deckOfBundleName } from '../../utils/sources'
import { inFirstSpace } from '../../utils/space'

/** Normalise the asset path within a bundle: directory-ish → index.html. */
function normaliseAssetPath(parts: string[]): string[] {
  if (parts.length === 0)
    return ['index.html']
  if (!extname(parts[parts.length - 1]!))
    return [...parts, 'index.html']
  return parts
}

/**
 * Frozen-bundle static server. `/frozen/<name>/<...>` resolves the name to its
 * deck, gates the request on that deck, then serves the asset of the deck's own
 * bundle from S3, or from the local `.frozen/` directory when no S3 credentials
 * are configured.
 * The bundle is resolved and the deck is read on every request: both are
 * lookups in the local database, and a memo here once left a closed deck open
 * and an undeclared bundle unreachable.
 * A published bundle has a publication mark beside its files: its pages, outside
 * `_storybook/`, then load their files from the static bucket at the address of
 * the mark (`withStaticBase`).
 *
 * @throws {404} the bundle or the file does not exist, or the space is not the first one
 */
export default defineEventHandler(async (event) => {
  const [name, ...rest] = requestPathSegments(event) as [string, ...string[]]
  // The bundles are those of the first space (`freezeDeck`).
  const deck = inFirstSpace() && isDeckSlug(name) ? await deckOfBundleName(name) : null
  // The bundle read is the one of the deck the gate decides on, whatever name the URL gives.
  const bundle = deck ? deck.frozenBundle ?? deck.slug : null
  const gate = deck && bundle && isDeckSlug(bundle) ? await gateOptionsOf(deck.slug) : null
  if (!deck || !gate || !bundle)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const assetParts = normaliseAssetPath(rest)
  const assetPath = assetParts.join('/')
  // The mark lists the secret paths of the bundle, which `--revoke` must be able to cut.
  if (assetPath === PUBLICATION_MARK || assetPath.startsWith(`${PUBLICATION_MARK}/`))
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  // The gate comes before any byte is read. A visitor unlocks a protected deck
  // through `/p/<alias>`, and arrives here carrying the cookie.
  await gateDeckAccess(event, gate)

  const isPublic = gate.status === 'public'
  const cacheControl = isPublic ? 'public, max-age=300' : 'private, no-store'

  const asset = await readBundleFile(bundle, assetParts)
  if (!asset)
    throw createError({ statusCode: 404, statusMessage: 'Asset not found' })
  let { body } = asset

  if (assetPath.endsWith('.html') && assetParts[0] !== BUNDLE_STORYBOOK_DIR) {
    const base = await readPublicationBase(bundle)
    if (base)
      body = Buffer.from(withStaticBase(body.toString(), bundle, assetPath, base))
  }
  if (isPublic && assetParts.at(-1) === 'index.html')
    body = Buffer.from(await withPreviewImage(event, body.toString(), deck))

  setResponseHeader(event, 'Content-Type', asset.contentType || contentTypeOf(assetPath))
  setResponseHeader(event, 'Content-Length', body.byteLength)
  setResponseHeader(event, 'Cache-Control', cacheControl)
  setResponseHeader(event, 'X-Frozen-Source', asset.source)
  return body
})
