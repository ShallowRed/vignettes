import { describe, expect, it } from 'vitest'
import { readDatabaseConfig } from '../../layers/studio/server/db/config'
import { opensSpaces, productionConfigProblem, readSpaceSettings } from '../../layers/studio/server/utils/config'
import { readOrigins } from '../../layers/studio/shared/origins/instance'
import { frozenS3ConfigFromEnv } from '../../layers/studio/shared/storage/frozen-s3'
import { s3BucketConfigFromEnv } from '../../layers/studio/shared/storage/s3-bucket'

const BUCKET = {
  NUXT_FROZEN_S3_BUCKET: 'vignettes',
  NUXT_FROZEN_S3_ACCESS_KEY_ID: 'key',
  NUXT_FROZEN_S3_SECRET_ACCESS_KEY: 'secret',
}

const SPACES_BUCKET = {
  NUXT_SPACES_S3_BUCKET: 'vignettes-spaces',
  NUXT_SPACES_S3_ACCESS_KEY_ID: 'key',
  NUXT_SPACES_S3_SECRET_ACCESS_KEY: 'secret',
}

function problemWith(env: Record<string, string>): string | undefined {
  return productionConfigProblem({ database: readDatabaseConfig(env), frozenS3: frozenS3ConfigFromEnv(env), spacesS3: s3BucketConfigFromEnv(env, 'NUXT_SPACES_S3'), origins: readOrigins(env, { enabled: false }), ...readSpaceSettings(env, { enabled: false }) })
}

describe('productionConfigProblem', () => {
  it('refuses a PostgreSQL server without the bucket, where the media would land on the container disk', () => {
    expect(problemWith({ NUXT_DATABASE_URL: 'postgres://db/app' })).toMatch(/NUXT_FROZEN_S3_BUCKET/)
    expect(problemWith({ NUXT_DATABASE_URL: 'postgres://db/app', NUXT_FROZEN_S3_BUCKET: 'vignettes' })).toMatch(/NUXT_FROZEN_S3_BUCKET/)
  })

  it('accepts a PostgreSQL server with the bucket, and a local database without it', () => {
    expect(problemWith({ NUXT_DATABASE_URL: 'postgres://db/app', ...BUCKET })).toBeUndefined()
    expect(problemWith({ NUXT_DATABASE_DRIVER: 'sqlite' })).toBeUndefined()
    expect(problemWith({})).toBeUndefined()
  })

  it('refuses a deck origin without a studio origin apart from it, or a value that is not an address', () => {
    expect(problemWith({ NUXT_PUBLIC_DECKS_URL: 'https://decks.example' })).toMatch(/NUXT_STUDIO_URL/)
    expect(problemWith({ NUXT_PUBLIC_DECKS_URL: 'https://decks.example', NUXT_STUDIO_URL: 'https://decks.example/studio' })).toMatch(/another origin/)
    expect(problemWith({ NUXT_PUBLIC_DECKS_URL: 'decks.example', NUXT_STUDIO_URL: 'https://app.example' })).toMatch(/are addresses/)
    expect(problemWith({ NUXT_PUBLIC_DECKS_URL: 'https://decks.example', NUXT_STUDIO_URL: 'https://app.example' })).toBeUndefined()
  })

  it('refuses the space addresses without the two origins, except in the build of a frozen bundle', () => {
    expect(problemWith({ NUXT_SPACE_ADDRESSES: '1' })).toMatch(/NUXT_PUBLIC_DECKS_URL/)
    expect(problemWith({ NUXT_SPACE_ADDRESSES: '1', NUXT_PUBLIC_DECKS_URL: 'https://decks.example', NUXT_STUDIO_URL: 'https://app.example' })).toBeUndefined()
    expect(readSpaceSettings({ NUXT_SPACE_ADDRESSES: '1', NUXT_SPACE_SIGNUP: '1' }, { enabled: true })).toEqual({ spaceAddresses: false, spaceSignup: false, spacePurge: undefined, backupRetentionDays: undefined })
  })

  it('refuses the creation of spaces on a PostgreSQL server without the bucket of their images', () => {
    const signup = { NUXT_DATABASE_URL: 'postgres://db/app', ...BUCKET, NUXT_SPACE_SIGNUP: '1', NUXT_SPACE_ADDRESSES: '1', NUXT_PUBLIC_DECKS_URL: 'https://decks.example', NUXT_STUDIO_URL: 'https://app.example' }
    expect(problemWith(signup)).toMatch(/NUXT_SPACES_S3_BUCKET/)
    expect(problemWith({ ...signup, ...SPACES_BUCKET })).toBeUndefined()
  })

  it('refuses an erasure of the spaces without their bucket on a PostgreSQL server, or with another limit than a number from 1', () => {
    const server = { NUXT_DATABASE_URL: 'postgres://db/app', ...BUCKET }
    expect(problemWith({ ...server, NUXT_SPACE_PURGE: '20' })).toMatch(/NUXT_SPACES_S3_BUCKET/)
    expect(problemWith({ ...server, ...SPACES_BUCKET, NUXT_SPACE_PURGE: '20' })).toBeUndefined()
    expect(problemWith({ NUXT_SPACE_PURGE: '20' })).toBeUndefined()
    for (const value of ['0', '-1', '2.5', 'true', '1e3'])
      expect(problemWith({ ...server, ...SPACES_BUCKET, NUXT_SPACE_PURGE: value }), value).toMatch(/whole number/)
    expect(readSpaceSettings({ NUXT_SPACE_PURGE: '20' }, { enabled: true }).spacePurge).toBeUndefined()
  })

  it('states how long the backups keep what was erased only while the server erases', () => {
    const days = (env: Record<string, string>) => readSpaceSettings(env, { enabled: false }).backupRetentionDays
    expect(days({ NUXT_SPACE_PURGE: '20', NUXT_BACKUP_RETENTION_DAYS: '38' })).toBe(38)
    expect(days({ NUXT_BACKUP_RETENTION_DAYS: '38' })).toBeUndefined()
    for (const value of ['', '0', '-5', '38.5', 'soon'])
      expect(days({ NUXT_SPACE_PURGE: '20', NUXT_BACKUP_RETENTION_DAYS: value }), value).toBeUndefined()
  })

  it('refuses a bucket of the spaces without its keys, or that is the one of the instance', () => {
    const server = { NUXT_DATABASE_URL: 'postgres://db/app', ...BUCKET }
    expect(problemWith({ ...server, NUXT_SPACES_S3_BUCKET: 'vignettes-spaces' })).toMatch(/in part/)
    expect(problemWith({ ...server, ...SPACES_BUCKET, NUXT_SPACES_S3_BUCKET: '' })).toMatch(/in part/)
    expect(problemWith({ ...server, ...SPACES_BUCKET, NUXT_SPACES_S3_BUCKET: 'vignettes' })).toMatch(/the same bucket/)
    expect(problemWith({ ...server, ...SPACES_BUCKET })).toBeUndefined()
  })

  it('refuses the creation of spaces without the space addresses or on SQLite, where it stays closed', () => {
    const addresses = { NUXT_SPACE_ADDRESSES: '1', NUXT_PUBLIC_DECKS_URL: 'https://decks.example', NUXT_STUDIO_URL: 'https://app.example' }
    expect(problemWith({ NUXT_SPACE_SIGNUP: '1' })).toMatch(/NUXT_SPACE_ADDRESSES/)
    expect(problemWith({ NUXT_SPACE_SIGNUP: '1', ...addresses, NUXT_DATABASE_DRIVER: 'sqlite' })).toMatch(/PostgreSQL/)
    expect(problemWith({ NUXT_SPACE_SIGNUP: '1', ...addresses })).toBeUndefined()

    const database = readDatabaseConfig({})
    expect(opensSpaces({ spaceSignup: true, spaceAddresses: true, database })).toBe(true)
    expect(opensSpaces({ spaceSignup: false, spaceAddresses: true, database })).toBe(false)
    expect(opensSpaces({ spaceSignup: true, spaceAddresses: false, database })).toBe(false)
    expect(opensSpaces({ spaceSignup: true, spaceAddresses: true, database: readDatabaseConfig({ NUXT_DATABASE_DRIVER: 'sqlite' }) })).toBe(false)
  })
})
