import type { S3BucketConfig } from '#shared/storage/s3-bucket'
import type { S3Client } from '@aws-sdk/client-s3'
import type { Buffer } from 'node:buffer'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { mediaObjectKey, spaceMediaFolder } from '#shared/storage/media-s3'
import { isS3BucketConfigured } from '#shared/storage/s3-bucket'
import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3'
import { imageBucket, localImageFile, readSpaceImage } from '../storage/space-images'
import { serverConfig } from './config'
import { useInstanceStores } from './db'
import { makeS3Client } from './s3-client'
import { useMediaIndex } from './sources'
import { currentSpace } from './space'

const DELETION_TIMEOUT_MS = 30_000

/**
 * Writes an image of the current space to the bucket, or to the local `.media/`
 * directory without bucket credentials, once the space has room for it. An image
 * whose write fails keeps its room, which its next upload takes.
 */
export async function storeMedia(name: string, data: Buffer, mime: string): Promise<void> {
  await useMediaIndex().reserve(name, data.length)
  const bucket = imageBucket(currentSpace(), serverConfig())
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
  const file = localImageFile(currentSpace(), name)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, data)
}

/** An image of the current space, with the type the bucket gives it; none when it is missing. */
export async function readMedia(name: string): Promise<{ body: Buffer, contentType?: string } | undefined> {
  return await readSpaceImage(currentSpace(), name, serverConfig())
}

/** The bucket whose images the server deletes, none without bucket credentials: that of the spaces alone, never that of the instance. */
function deletionBucket(): S3BucketConfig | undefined {
  const { frozenS3, spacesS3 } = serverConfig()
  if (isS3BucketConfigured(spacesS3))
    return spacesS3
  if (isS3BucketConfigured(frozenS3))
    throw new Error('The images of the spaces are deleted in their own bucket alone: set NUXT_SPACES_S3_BUCKET')
  return undefined
}

async function deleteImages(client: S3Client, { bucket }: S3BucketConfig, keys: { Key: string }[], abortSignal?: AbortSignal): Promise<void> {
  // The answer is 200 even when a key stays.
  const { Errors: errors } = await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys } }), { abortSignal })
  if (errors?.length)
    throw new Error(`The bucket kept ${errors.length} images: ${errors[0]!.Code} on ${errors[0]!.Key}`)
}

/**
 * Deletes images of an open space that `PurgeStore.takeReleased` marked. One
 * request without a second attempt, abandoned after `DELETION_TIMEOUT_MS`: a late
 * one could take an image sent again once the mark is over.
 */
export async function eraseMedia(space: number, names: string[]): Promise<void> {
  const folder = spaceMediaFolder(space)
  const bucket = deletionBucket()
  if (bucket)
    await deleteImages(makeS3Client(bucket, { maxAttempts: 1 }), bucket, names.map(name => ({ Key: `${folder}${name}` })), AbortSignal.timeout(DELETION_TIMEOUT_MS))
  else
    await Promise.all(names.map(name => rm(localImageFile(space, name), { force: true })))
}

/**
 * Deletes the images of an erased space: its folder in the bucket of the spaces,
 * or under `.media/` without bucket credentials. Throws when one of them stays.
 */
export async function eraseSpaceMedia(space: number): Promise<void> {
  const folder = spaceMediaFolder(space)
  if (!(await useInstanceStores().spaces.state(space)).erased)
    throw new Error(`The space ${space} is not erased: its images stay`)
  const bucket = deletionBucket()
  if (!bucket) {
    await rm(join(process.cwd(), '.media', folder), { recursive: true, force: true })
    return
  }
  const client = makeS3Client(bucket)
  let token: string | undefined
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket.bucket, Prefix: folder, ContinuationToken: token }))
    const keys = (page.Contents ?? []).map(({ Key }) => ({ Key: Key! }))
    if (keys.length > 0)
      await deleteImages(client, bucket, keys)
    token = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (token)
}
