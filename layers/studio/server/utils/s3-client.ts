// The S3 client of a bucket of the instance. The standalone scripts import it
// by relative path, outside Nitro.
import type { S3ClientConfig } from '@aws-sdk/client-s3'
import type { S3BucketConfig } from '../../shared/storage/s3-bucket.ts'
import { Buffer } from 'node:buffer'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'

export function makeS3Client(c: Pick<S3BucketConfig, 'endpoint' | 'region' | 'accessKeyId' | 'secretAccessKey'>, options: Pick<S3ClientConfig, 'maxAttempts'> = {}): S3Client {
  return new S3Client({
    ...options,
    endpoint: c.endpoint,
    region: c.region,
    credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
  })
}

/** An object of the bucket, with the type the bucket gives it; undefined when the key is missing. */
export async function readObject(bucket: S3BucketConfig, key: string): Promise<{ body: Buffer, contentType?: string } | undefined> {
  try {
    const { Body, ContentType } = await makeS3Client(bucket).send(new GetObjectCommand({ Bucket: bucket.bucket, Key: key }))
    return { body: Buffer.from(await Body!.transformToByteArray()), contentType: ContentType }
  }
  catch (error: unknown) {
    const { $metadata, name } = error as { $metadata?: { httpStatusCode?: number }, name?: string }
    if ($metadata?.httpStatusCode === 404 || name === 'NoSuchKey')
      return undefined
    throw error
  }
}
