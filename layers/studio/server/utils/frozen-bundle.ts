import type { BundleState } from '#shared/presentations'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { frozenObjectKey } from '#shared/storage/frozen-s3'
import { isS3BucketConfigured } from '#shared/storage/s3-bucket'
import { parsePublicationMark, PUBLICATION_MARK } from '#shared/storage/static-s3'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { bundleDeckDir } from '@vignettes/freeze/descriptor'
import { serverConfig } from './config'
import { fileUnder } from './request-path'
import { makeS3Client } from './s3-client'

/**
 * The frozen bundles: the `frozen/<bundle>/` keys of the private bucket, or the
 * `.frozen/<bundle>/` directory under the working directory when no bucket is
 * configured.
 */

/** A file of a bundle, from the private bucket or from `.frozen/`; none when it is missing. */
export async function readBundleFile(bundle: string, parts: string[]): Promise<{ body: Buffer, contentType?: string, source: 's3' | 'local' } | undefined> {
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

/** The address of the loaded files of a published bundle, from its publication mark; none while it is unpublished. */
export async function readPublicationBase(bundle: string): Promise<string | undefined> {
  const mark = await readBundleFile(bundle, [PUBLICATION_MARK])
  return (mark && parsePublicationMark(mark.body.toString())?.base) ?? undefined
}

/** The page, the text and the publication address of the bundle of a deck. */
export async function readBundleState(bundle: string, slug: string): Promise<BundleState> {
  const [page, source, base] = await Promise.all([
    readBundleFile(bundle, ['slides', bundleDeckDir(slug), 'index.html']),
    readBundleFile(bundle, ['source', `${slug}.md`]),
    readPublicationBase(bundle),
  ])
  return { page: !!page, source: source?.body.toString() ?? null, base: base ?? null }
}
