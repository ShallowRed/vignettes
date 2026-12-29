import type { S3BucketConfig } from '#shared/storage/s3-bucket'
import type { Buffer } from 'node:buffer'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { FIRST_SPACE } from '#shared/spaces'
import { mediaObjectKey, spaceMediaFolder } from '#shared/storage/media-s3'
import { isS3BucketConfigured } from '#shared/storage/s3-bucket'
import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3'
import { serverConfig } from './config'
import { useInstanceStores } from './db'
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

/**
 * Deletes the images of an erased space: its folder in the bucket of the spaces,
 * or under `.media/` without bucket credentials. Throws when one of them stays.
 */
export async function eraseSpaceMedia(space: number): Promise<void> {
  const folder = spaceMediaFolder(space)
  if (!(await useInstanceStores().spaces.state(space)).erased)
    throw new Error(`The space ${space} is not erased: its images stay`)
  const { frozenS3, spacesS3 } = serverConfig()
  if (!isS3BucketConfigured(spacesS3)) {
    if (isS3BucketConfigured(frozenS3))
      throw new Error('The images of the spaces are deleted in their own bucket alone: set NUXT_SPACES_S3_BUCKET')
    await rm(join(process.cwd(), '.media', folder), { recursive: true, force: true })
    return
  }
  const client = makeS3Client(spacesS3)
  let token: string | undefined
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: spacesS3.bucket, Prefix: folder, ContinuationToken: token }))
    const keys = (page.Contents ?? []).map(({ Key }) => ({ Key: Key! }))
    if (keys.length > 0) {
      // The answer is 200 even when a key stays.
      const { Errors: errors } = await client.send(new DeleteObjectsCommand({ Bucket: spacesS3.bucket, Delete: { Objects: keys } }))
      if (errors?.length)
        throw new Error(`The bucket kept ${errors.length} images of the space ${space}: ${errors[0]!.Code} on ${errors[0]!.Key}`)
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (token)
}
