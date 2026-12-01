// The S3 client of a bucket of the instance. The standalone scripts import it
// by relative path, outside Nitro.
import type { S3BucketConfig } from '../../shared/storage/s3-bucket.ts'
import { S3Client } from '@aws-sdk/client-s3'

export function makeS3Client(c: Pick<S3BucketConfig, 'endpoint' | 'region' | 'accessKeyId' | 'secretAccessKey'>): S3Client {
  return new S3Client({
    endpoint: c.endpoint,
    region: c.region,
    credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
  })
}
