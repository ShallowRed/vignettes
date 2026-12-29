import type { RoleMap } from '#shared/access'
import type { FrozenS3Config } from '#shared/storage/frozen-s3'
import type { S3BucketConfig } from '#shared/storage/s3-bucket'
import type { TrialFeature } from '#shared/trials'
import type { BundleConfig } from '@vignettes/freeze/bundle'
import type { SessionConfig } from 'h3'
import type { DatabaseConfig } from '../db/config'
import process from 'node:process'
import { readRoleMap } from '#shared/access'
import { frozenS3ConfigFromEnv } from '#shared/storage/frozen-s3'
import { isS3BucketConfigured, s3BucketConfigFromEnv } from '#shared/storage/s3-bucket'
import { measuresAudience } from '#shared/telemetry/umami'
import { readTrials } from '#shared/trials'
import { readBundleConfig } from '@vignettes/freeze/bundle'
import { readDatabaseConfig } from '../db/config'

/**
 * The server's configuration: the one module of `server/` that reads
 * `process.env`. It reads at each call, since `infisical run` injects the values
 * when the process starts and the tests change them between cases; the
 * `NUXT_FROZEN_S3_*` names do not fit Nuxt's runtime override (see
 * `runtimeConfig` in nuxt.config.ts).
 */
export interface ServerConfig {
  database: DatabaseConfig
  sessionPassword?: string
  contentDir?: string
  contentToken?: string
  recetteEnabled: boolean
  /** The features on trial this instance opens without the acceptance kit (`NUXT_TRIALS`). */
  trials: TrialFeature[]
  /** Cookies carry `Secure` in production builds. */
  secureCookies: boolean
  roleMap: RoleMap
  frozenS3: FrozenS3Config
  /** The bucket of the images of every space but the first (`NUXT_SPACES_S3_*`), which has its own key. */
  spacesS3: S3BucketConfig
  /** The number of proxies in front of the server that append to `X-Forwarded-For` (see `clientAddress`). */
  trustedProxyHops: number
  /** The build of a frozen bundle, which serves one deck. */
  bundle: BundleConfig
  origins: Origins
  /** Whether the addresses name the space: a segment on the studio, a subdomain of the deck origin. */
  spaceAddresses: boolean
  /** Whether any account may create a space (`NUXT_SPACE_SIGNUP`); the routes read `opensSpaces`. */
  spaceSignup: boolean
  /**
   * How many closed spaces and accounts one run of the task `spaces:purge` may
   * erase (`NUXT_SPACE_PURGE`): without it, the task erases nothing. A value that
   * is no such number reads `null`.
   */
  spacePurge?: number | null
  /** The address that receives a signal after each run of the task without a failure. */
  purgeHeartbeatUrl?: string
  /** The origins of the telemetry services this instance sends to. */
  telemetryOrigins: string[]
}

/**
 * The origins of an instance that serves its decks apart from the studio, so
 * that a script of a deck page never runs with a session of the studio. Without
 * `decks`, and in a frozen bundle, one origin serves everything. A value that is
 * not an address reads `null`.
 */
export interface Origins {
  studio?: string | null
  decks?: string | null
}

function originOf(value: string | undefined): string | null | undefined {
  if (!value?.trim())
    return undefined
  try {
    return new URL(value.trim()).origin
  }
  catch {
    return null
  }
}

export function readOrigins(env: Record<string, string | undefined>, bundle: Pick<BundleConfig, 'enabled'>): Origins {
  if (bundle.enabled)
    return {}
  return { studio: originOf(env.NUXT_STUDIO_URL), decks: originOf(env.NUXT_PUBLIC_DECKS_URL) }
}

/** A frozen bundle holds one deck and has neither origin: it leaves the settings of the spaces out. */
export function readSpaceSettings(env: Record<string, string | undefined>, bundle: Pick<BundleConfig, 'enabled'>): Pick<ServerConfig, 'spaceAddresses' | 'spaceSignup' | 'spacePurge'> {
  const purge = env.NUXT_SPACE_PURGE?.trim()
  return {
    spacePurge: purge && !bundle.enabled ? (/^[1-9]\d{0,5}$/.test(purge) ? Number(purge) : null) : undefined,
    spaceAddresses: env.NUXT_SPACE_ADDRESSES === '1' && !bundle.enabled,
    spaceSignup: env.NUXT_SPACE_SIGNUP === '1' && !bundle.enabled,
  }
}

/**
 * The origins of Umami, when the instance measures its audience, and of the
 * error tracker, from their address and their DSN. A value that is no https
 * address is left out: an error in a telemetry value never stops the server.
 */
export function readTelemetryOrigins(env: Record<string, string | undefined>): string[] {
  const umami = { host: env.NUXT_PUBLIC_UMAMI_HOST ?? '', studioWebsiteId: env.NUXT_PUBLIC_UMAMI_STUDIO_WEBSITE_ID ?? '', decksWebsiteId: env.NUXT_PUBLIC_UMAMI_DECKS_WEBSITE_ID ?? '' }
  const origins = [measuresAudience(umami) ? umami.host : undefined, env.NUXT_PUBLIC_ERROR_TRACKING_DSN].flatMap((value) => {
    const origin = originOf(value)
    return origin?.startsWith('https://') ? [origin] : []
  })
  return [...new Set(origins)]
}

export function serverConfig(): ServerConfig {
  const env = process.env
  const bundle = readBundleConfig(env)
  return {
    sessionPassword: env.NUXT_SESSION_PASSWORD,
    database: readDatabaseConfig(env),
    contentDir: env.NUXT_CONTENT_DIR,
    contentToken: env.NUXT_CONTENT_TOKEN?.trim() || undefined,
    recetteEnabled: env.NUXT_RECETTE_ENABLED === '1',
    trials: readTrials(env.NUXT_TRIALS),
    // Written out so the build replaces it, as Nitro does for `process.env.NODE_ENV`.
    secureCookies: process.env.NODE_ENV === 'production',
    roleMap: readRoleMap(env),
    frozenS3: frozenS3ConfigFromEnv(env),
    spacesS3: s3BucketConfigFromEnv(env, 'NUXT_SPACES_S3'),
    trustedProxyHops: /^\d+$/.test(env.NUXT_TRUSTED_PROXY_HOPS ?? '') ? Number(env.NUXT_TRUSTED_PROXY_HOPS) : 0,
    bundle,
    origins: readOrigins(env, bundle),
    ...readSpaceSettings(env, bundle),
    purgeHeartbeatUrl: env.NUXT_PURGE_HEARTBEAT_URL?.trim() || undefined,
    telemetryOrigins: readTelemetryOrigins(env),
  }
}

/**
 * Whether the accounts of this instance create spaces: with the setting, on a
 * database that takes several spaces and with the addresses that name them.
 * Without these addresses, a second space would stop the next start of the server.
 */
export function opensSpaces({ spaceSignup, spaceAddresses, database }: Pick<ServerConfig, 'spaceSignup' | 'spaceAddresses' | 'database'> = serverConfig()): boolean {
  return spaceSignup && spaceAddresses && database.driver !== 'sqlite'
}

/** The session of the studio, as nuxt-auth-utils passes it to h3 `useSession`. */
export interface SessionSettings {
  /** The name of the session cookie. */
  name: string
  password?: string
  /** Seconds from the login after which the session ends, whatever its use. */
  maxAge?: number
  /** The iron options of a seal; `ttl`, in milliseconds, ends a session that no request reseals for that long. */
  seal?: SessionConfig['seal']
}

/**
 * The settings of `runtimeConfig.session` (nuxt.config.ts), read by every server
 * module that names the session cookie or follows the lifetimes of a session.
 * The password falls back to the env var, which runtimeConfig only merges at
 * the first `getUserSession` call.
 */
export function sessionSettings(): SessionSettings {
  const session = useRuntimeConfig().session as Partial<SessionConfig> | undefined
  return {
    name: session?.name || 'nuxt-session',
    password: session?.password || serverConfig().sessionPassword,
    maxAge: session?.maxAge,
    seal: session?.seal,
  }
}

/**
 * Why a production server refuses to start on this configuration, or nothing.
 * A PostgreSQL server keeps the rows outside the container. Without the bucket,
 * the server writes the uploaded media to the container's disk and reads the
 * published themes from it, and a platform such as Scalingo empties that disk at
 * each restart. The images of the spaces that accounts create have a bucket of
 * their own, whose key may delete. The deck origin needs the studio origin,
 * where it sends every other route.
 */
export function productionConfigProblem(config: Pick<ServerConfig, 'database' | 'frozenS3' | 'spacesS3' | 'origins' | 'spaceAddresses' | 'spaceSignup' | 'spacePurge'>): string | undefined {
  if (config.database.driver === 'postgres' && !isS3BucketConfigured(config.frozenS3))
    return 'NUXT_DATABASE_URL names a PostgreSQL server, and the bucket is not configured: set NUXT_FROZEN_S3_BUCKET, NUXT_FROZEN_S3_ACCESS_KEY_ID and NUXT_FROZEN_S3_SECRET_ACCESS_KEY.'
  const { spacesS3 } = config
  if ((spacesS3.bucket || spacesS3.accessKeyId || spacesS3.secretAccessKey) && !isS3BucketConfigured(spacesS3))
    return 'The bucket of the spaces is configured in part: set NUXT_SPACES_S3_BUCKET, NUXT_SPACES_S3_ACCESS_KEY_ID and NUXT_SPACES_S3_SECRET_ACCESS_KEY.'
  if (spacesS3.bucket && spacesS3.bucket === config.frozenS3.bucket)
    return 'NUXT_SPACES_S3_BUCKET and NUXT_FROZEN_S3_BUCKET name the same bucket: the images of the spaces need another one, whose key may delete.'
  const { studio, decks } = config.origins
  if (decks === null || studio === null)
    return 'NUXT_PUBLIC_DECKS_URL and NUXT_STUDIO_URL are addresses, such as https://decks.example.org.'
  if (decks && (!studio || studio === decks))
    return 'NUXT_PUBLIC_DECKS_URL serves the decks apart from the studio: set NUXT_STUDIO_URL to the address of the studio, another origin.'
  if (config.spaceAddresses && !decks)
    return 'NUXT_SPACE_ADDRESSES=1 serves the decks of each space from a subdomain: set NUXT_PUBLIC_DECKS_URL and NUXT_STUDIO_URL.'
  if (config.spaceSignup && !opensSpaces(config))
    return 'NUXT_SPACE_SIGNUP=1 lets any account create a space: set NUXT_SPACE_ADDRESSES=1, on a PostgreSQL database.'
  if (config.spaceSignup && config.database.driver === 'postgres' && !isS3BucketConfigured(spacesS3))
    return 'NUXT_SPACE_SIGNUP=1 lets any account create a space, whose images need a bucket apart: set NUXT_SPACES_S3_BUCKET, NUXT_SPACES_S3_ACCESS_KEY_ID and NUXT_SPACES_S3_SECRET_ACCESS_KEY.'
  if (config.spacePurge === null)
    return 'NUXT_SPACE_PURGE is the number of closed spaces and accounts that one run may erase: set a whole number from 1, or remove it.'
  if (config.spacePurge && config.database.driver === 'postgres' && !isS3BucketConfigured(spacesS3))
    return 'NUXT_SPACE_PURGE erases the images of the spaces in their own bucket: set NUXT_SPACES_S3_BUCKET, NUXT_SPACES_S3_ACCESS_KEY_ID and NUXT_SPACES_S3_SECRET_ACCESS_KEY.'
}
