import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { contentTypeOf } from '#shared/storage/content-types'
import { isS3BucketConfigured } from '#shared/storage/s3-bucket'
import { themeLocalPath, themeObjectKey } from '#shared/storage/themes-s3'
import { serverConfig } from '../../utils/config'
import { fileUnder, requestPathSegments } from '../../utils/request-path'
import { readObject } from '../../utils/s3-client'

/**
 * Tenant theme files: `/themes/<name>.css` and `/themes/<name>/assets/...`
 * streamed from the themes folder of the instance in the bucket, or read from
 * the local `.themes/` directory on a deployment with no bucket credentials.
 * The application's own themes are static files under `public/themes/`, served
 * before this route; only names absent there reach it.
 * Theme files are public by nature (a stylesheet loads without a session).
 *
 * @throws {404} no published theme has this file
 */
export default defineEventHandler(async (event) => {
  const parts = requestPathSegments(event)

  const cfg = serverConfig().frozenS3
  const folder = join(process.cwd(), themeLocalPath())
  const file = isS3BucketConfigured(cfg)
    ? await readObject(cfg, themeObjectKey(cfg.themesPrefix, ...parts))
    : await readFile(fileUnder(folder, parts)).then(body => ({ body, contentType: undefined }), () => undefined)
  if (!file)
    throw createError({ statusCode: 404, statusMessage: 'Theme not found' })
  const { body, contentType } = file

  setResponseHeader(event, 'Content-Type', contentType || contentTypeOf(parts[parts.length - 1]!))
  setResponseHeader(event, 'Content-Length', body.byteLength)
  setResponseHeader(event, 'Cache-Control', 'public, max-age=300')
  return body
})
