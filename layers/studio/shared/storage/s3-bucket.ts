// Configuration of a bucket of the instance, read from the variables that
// share one prefix. Pure, so the server and the standalone scripts both use it;
// the client itself is built in server/utils/s3-client.ts.

export interface S3BucketConfig {
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}

export function isS3BucketConfigured<T extends S3BucketConfig>(c: Partial<T> | undefined): c is T {
  return Boolean(c?.endpoint && c.region && c.bucket && c.accessKeyId && c.secretAccessKey)
}

/**
 * The bucket whose variables start with `prefix` (`<prefix>_BUCKET`,
 * `<prefix>_ACCESS_KEY_ID`…), with Scaleway fr-par as the default endpoint and
 * region. The bucket name and the credentials have no default: without them
 * `isS3BucketConfigured` is false.
 */
export function s3BucketConfigFromEnv(env: Record<string, string | undefined>, prefix: string): S3BucketConfig {
  return {
    endpoint: env[`${prefix}_ENDPOINT`] || 'https://s3.fr-par.scw.cloud',
    region: env[`${prefix}_REGION`] || 'fr-par',
    bucket: env[`${prefix}_BUCKET`] || '',
    accessKeyId: env[`${prefix}_ACCESS_KEY_ID`] || '',
    secretAccessKey: env[`${prefix}_SECRET_ACCESS_KEY`] || '',
  }
}
