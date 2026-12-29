import type { S3BucketConfig } from '#shared/storage/s3-bucket'
import type { Buffer } from 'node:buffer'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { FIRST_SPACE } from '#shared/spaces'
import { mediaObjectKey } from '#shared/storage/media-s3'
import { isS3BucketConfigured } from '#shared/storage/s3-bucket'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { serverConfig } from './config'
import { fileUnder } from './request-path'
import { makeS3Client, readObject } from './s3-client'
import { useMediaIndex } from './sources'
import { currentSpace } from './space'

/**
 * The bucket that holds the images of the current space, none without bucket
 * credentials. A space other than the first keeps them in the bucket of the
 * spaces, whose key may delete, and in that of the instance when it is not set.
 */
function imageBucket(): S3BucketConfig | undefined {
  const { frozenS3, spacesS3 } = serverConfig()
  if (currentSpace() !== FIRST_SPACE && isS3BucketConfigured(spacesS3))
    return spacesS3
  return isS3BucketConfigured(frozenS3) ? frozenS3 : undefined
}

/** The file of an image without bucket credentials: its key under `.media/`, without the `media/` prefix of the first space. */
function localFile(name: string): string {
  return fileUnder(join(process.cwd(), '.media'), mediaObjectKey(currentSpace(), name).replace(/^media\//, '').split('/'))
}

/**
 * Writes an image of the current space to the bucket, or to the local `.media/`
 * directory without bucket credentials, once the space has room for it. An image
 * whose write fails keeps its room, which its next upload takes.
 */
export async function storeMedia(name: string, data: Buffer, mime: string): Promise<void> {
  await useMediaIndex().reserve(name, data.length)
  const bucket = imageBucket()
  if (bucket) {
    await makeS3Client(bucket).send(new PutObjectCommand({
      Bucket: bucket.bucket,
      Key: mediaObjectKey(currentSpace(), name),
      Body: data,
      ContentType: mime,
      CacheControl: 'public, max-age=31536000, immutable',
    }))
    return
  }
  const file = localFile(name)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, data)
}

/** An image of the current space, with the type the bucket gives it; none when it is missing. */
export async function readMedia(name: string): Promise<{ body: Buffer, contentType?: string } | undefined> {
  const bucket = imageBucket()
  if (!bucket)
    return await readFile(localFile(name)).then(body => ({ body }), () => undefined)
  return await readObject(bucket, mediaObjectKey(currentSpace(), name))
}
