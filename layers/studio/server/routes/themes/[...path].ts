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
 * `/themes/**`: the themes of the organisation, from the bucket or the local
 * `.themes/` directory, open to everyone. The themes of the application are
 * static files, served first.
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
