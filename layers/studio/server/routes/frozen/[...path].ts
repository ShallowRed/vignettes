import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import process from 'node:process'
import { contentTypeOf } from '#shared/storage/content-types'
import { frozenObjectKey } from '#shared/storage/frozen-s3'
import { isS3BucketConfigured } from '#shared/storage/s3-bucket'
import { parsePublicationMark, PUBLICATION_MARK } from '#shared/storage/static-s3'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { isDeckSlug } from '@vignettes/core/deck'
import { gateDeckAccess, gateOptionsOf } from '../../utils/access'
import { serverConfig } from '../../utils/config'
import { withStaticBase } from '../../utils/frozen-page'
import { withPreviewImage } from '../../utils/frozen-preview'
import { fileUnder, requestPathSegments } from '../../utils/request-path'
import { makeS3Client } from '../../utils/s3-client'
import { deckOfBundleName } from '../../utils/sources'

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
 */

/** Normalise the asset path within a bundle: directory-ish → index.html. */
function normaliseAssetPath(parts: string[]): string[] {
  if (parts.length === 0)
    return ['index.html']
  if (!extname(parts[parts.length - 1]!))
    return [...parts, 'index.html']
  return parts
}

/** A file of a bundle, from the private bucket or from `.frozen/`; none when it is missing. */
async function readBundleFile(bundle: string, parts: string[]): Promise<{ body: Buffer, contentType?: string, source: 's3' | 'local' } | undefined> {
  const cfg = serverConfig().frozenS3
  if (isS3BucketConfigured(cfg)) {
    try {
      const res = await makeS3Client(cfg).send(
        new GetObjectCommand({ Bucket: cfg.bucket, Key: frozenObjectKey(bundle, parts.join('/')) }),
      )
      return { body: Buffer.from(await res.Body!.transformToByteArray()), contentType: res.ContentType, source: 's3' }
    }
    catch (err: unknown) {
      const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode
      if (status === 404 || (err as { name?: string })?.name === 'NoSuchKey')
        return undefined
      throw err
    }
  }
  try {
    return { body: await readFile(fileUnder(join(process.cwd(), '.frozen', bundle), parts)), source: 'local' }
  }
  catch {
    return undefined
  }
}

export default defineEventHandler(async (event) => {
  const [name, ...rest] = requestPathSegments(event) as [string, ...string[]]
  const deck = isDeckSlug(name) ? await deckOfBundleName(name) : null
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

  if (assetPath.endsWith('.html') && assetParts[0] !== '_storybook') {
    const mark = await readBundleFile(bundle, [PUBLICATION_MARK])
    const base = mark && parsePublicationMark(mark.body.toString())?.base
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
