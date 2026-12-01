// Configuration and object keys of the bucket hosting frozen deck bundles. Pure,
// so the server and the standalone upload scripts both use it.
import type { S3BucketConfig } from './s3-bucket.ts'
import { s3BucketConfigFromEnv } from './s3-bucket.ts'

export interface FrozenS3Config extends S3BucketConfig {
  /**
   * The folder of the bucket that holds the published themes of this instance,
   * empty for the root: two instances that share the bucket keep apart the
   * themes each one serves.
   */
  themesPrefix: string
}

/** Object key for a frozen asset: `frozen/<alias>/<...parts>`. */
export function frozenObjectKey(alias: string, ...parts: string[]): string {
  return ['frozen', alias, ...parts.flatMap(p => p.split('/').filter(Boolean))].join('/')
}

/**
 * The bucket configuration as the runtime receives it. Read from `process.env`
 * at call time, not from `useRuntimeConfig`: the `NUXT_FROZEN_S3_*` names do not
 * follow Nuxt's override convention and `infisical run` injects them at start.
 * Without a bucket name and credentials, the files are read from disk.
 */
export function frozenS3ConfigFromEnv(env: Record<string, string | undefined>): FrozenS3Config {
  return {
    ...s3BucketConfigFromEnv(env, 'NUXT_FROZEN_S3'),
    themesPrefix: (env.NUXT_FROZEN_S3_THEMES_PREFIX ?? '').split('/').filter(Boolean).join('/'),
  }
}
