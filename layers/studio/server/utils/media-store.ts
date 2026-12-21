import { Buffer } from 'node:buffer'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { mediaObjectKey } from '#shared/storage/media-s3'
import { isS3BucketConfigured } from '#shared/storage/s3-bucket'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { serverConfig } from './config'
import { fileUnder } from './request-path'
import { makeS3Client } from './s3-client'
import { currentSpace } from './space'

/** The file of an image without bucket credentials: its key under `.media/`, without the `media/` prefix of the first space. */
function localFile(name: string): string {
  return fileUnder(join(process.cwd(), '.media'), mediaObjectKey(currentSpace(), name).replace(/^media\//, '').split('/'))
}

/** Writes an image of the current space to the bucket, or to the local `.media/` directory without bucket credentials. */
export async function storeMedia(name: string, data: Buffer, mime: string): Promise<void> {
  const cfg = serverConfig().frozenS3
  if (isS3BucketConfigured(cfg)) {
    await makeS3Client(cfg).send(new PutObjectCommand({
      Bucket: cfg.bucket,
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
  const cfg = serverConfig().frozenS3
  if (!isS3BucketConfigured(cfg))
    return await readFile(localFile(name)).then(body => ({ body }), () => undefined)
  try {
    const res = await makeS3Client(cfg).send(new GetObjectCommand({ Bucket: cfg.bucket, Key: mediaObjectKey(currentSpace(), name) }))
    return { body: Buffer.from(await res.Body!.transformToByteArray()), contentType: res.ContentType }
  }
  catch (err: unknown) {
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode
    if (status === 404 || (err as { name?: string })?.name === 'NoSuchKey')
      return undefined
    throw err
  }
}
