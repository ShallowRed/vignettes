import type { Buffer } from 'node:buffer'
import type { S3BucketConfig } from '../../shared/storage/s3-bucket.ts'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { safePathSegments } from '@vignettes/core/paths'
import { FIRST_SPACE } from '../../shared/spaces/index.ts'
import { mediaObjectKey } from '../../shared/storage/media-s3.ts'
import { isS3BucketConfigured } from '../../shared/storage/s3-bucket.ts'
import { readObject } from '../utils/s3-client.ts'

// Where the images of a space are. The command `space-export` runs this module
// with Node, outside Nitro: imports by relative path.

/** The bucket of the instance, and the one of the spaces. */
export interface ImageBuckets {
  frozenS3: S3BucketConfig
  spacesS3: S3BucketConfig
}

/**
 * The bucket that holds the images of a space, none without bucket credentials.
 * A space other than the first keeps them in the bucket of the spaces, whose key
 * may delete, and in that of the instance when it is not set.
 */
export function imageBucket(space: number, { frozenS3, spacesS3 }: ImageBuckets): S3BucketConfig | undefined {
  if (space !== FIRST_SPACE && isS3BucketConfigured(spacesS3))
    return spacesS3
  return isS3BucketConfigured(frozenS3) ? frozenS3 : undefined
}

/** The file of an image without bucket credentials: its key under `.media/`, without the `media/` prefix of the first space. */
export function localImageFile(space: number, name: string): string {
  const segments = safePathSegments(name)
  if (!segments?.length)
    throw new Error(`${name} names no image`)
  return join(process.cwd(), '.media', mediaObjectKey(space, segments.join('/')).replace(/^media\//, ''))
}

/** An image of a space, with the type the bucket gives it; undefined when it is missing. */
export async function readSpaceImage(space: number, name: string, buckets: ImageBuckets): Promise<{ body: Buffer, contentType?: string } | undefined> {
  if (!safePathSegments(name)?.length)
    return undefined
  const bucket = imageBucket(space, buckets)
  if (!bucket)
    return await readFile(localImageFile(space, name)).then(body => ({ body }), () => undefined)
  return await readObject(bucket, mediaObjectKey(space, name))
}
