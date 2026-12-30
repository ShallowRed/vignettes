#!/usr/bin/env node
/**
 * Push the app files of the build, the directories of `APP_FILE_DIRS` in
 * `.output/public`, to the static bucket, when the build serves them from it
 * (`NUXT_APP_CDN_URL`). `scalingo-postbuild` runs it after the server build: a
 * failure fails the build, so the new container never starts with pages that
 * name missing files. A stylesheet of the build that names another file of the
 * public folder fails the build too.
 * It deletes nothing, so a page opened on an earlier build still finds its
 * files.
 *
 * Usage: node scripts/static-push.ts
 */
import type { S3Client } from '@aws-sdk/client-s3'
import type { S3BucketConfig } from '../layers/studio/shared/storage/s3-bucket.ts'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { makeS3Client } from '../layers/studio/server/utils/s3-client.ts'
import { contentTypeOf } from '../layers/studio/shared/storage/content-types.ts'
import { isS3BucketConfigured, s3BucketConfigFromEnv } from '../layers/studio/shared/storage/s3-bucket.ts'
import { APP_FILE_DIRS, BUILD_DIR, cacheControlOf, STATIC_S3_ENV_PREFIX, staticObjectKey, unservedReferences } from '../layers/studio/shared/storage/static-s3.ts'

/**
 * The object key of each app file of a public directory, with its path on disk.
 * The bucket sends a file as it is, whatever the browser accepts: the compressed
 * copies that Nitro writes for its server stay out.
 */
export function appFiles(publicDir: string): { key: string, path: string }[] {
  return APP_FILE_DIRS.flatMap((dir) => {
    let entries: string[]
    try {
      entries = readdirSync(join(publicDir, dir), { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && !/\.(?:br|gz)$/.test(entry.name))
        .map(entry => join(entry.parentPath, entry.name))
    }
    catch {
      return []
    }
    return entries.map(path => ({ key: staticObjectKey(relative(publicDir, path).split(sep).join('/')), path }))
  })
}

/** Whether the app files hold a build: a public directory without one would push nothing the pages load. */
export function hasBuildFiles(files: { key: string }[]): boolean {
  return files.some(file => file.key.startsWith(`${BUILD_DIR}/`))
}

/** The files of the public folder that the stylesheets of the build name outside the app file directories. */
export function unservedFiles(files: { key: string, path: string }[]): string[] {
  const css = files.filter(file => file.key.startsWith(`${BUILD_DIR}/`) && file.key.endsWith('.css'))
  return [...new Set(css.flatMap(file => unservedReferences(readFileSync(file.path, 'utf8'))))]
}

/** Write each app file to the bucket, a few at a time; the first failure stops the push. */
export async function pushAppFiles(client: Pick<S3Client, 'send'>, bucket: string, files: { key: string, path: string }[], concurrency = 8): Promise<number> {
  let next = 0
  let failed = false
  async function worker() {
    while (!failed && next < files.length) {
      const { key, path } = files[next++]!
      const body = readFileSync(path)
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentLength: body.byteLength,
        ContentType: contentTypeOf(key),
        CacheControl: cacheControlOf(key),
      })).catch((error: unknown) => {
        failed = true
        throw error
      })
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker))
  return files.length
}

/**
 * The static bucket to push to: none when the build serves its app files
 * itself (no `NUXT_APP_CDN_URL`), an error when the static url is set without
 * the bucket and its keys.
 */
export function pushTarget(env: Record<string, string | undefined>): { bucket: S3BucketConfig } | { skip: string } | { error: string } {
  if (!env.NUXT_APP_CDN_URL)
    return { skip: 'no NUXT_APP_CDN_URL, the server serves its app files' }
  const bucket = s3BucketConfigFromEnv(env, STATIC_S3_ENV_PREFIX)
  if (!isS3BucketConfigured(bucket))
    return { error: `NUXT_APP_CDN_URL is set without ${STATIC_S3_ENV_PREFIX}_BUCKET, ${STATIC_S3_ENV_PREFIX}_ACCESS_KEY_ID and ${STATIC_S3_ENV_PREFIX}_SECRET_ACCESS_KEY` }
  return { bucket }
}

async function main() {
  const target = pushTarget(process.env)
  if ('skip' in target) {
    console.log(`static-push: ${target.skip}`)
    return
  }
  if ('error' in target) {
    console.error(`static-push: ${target.error}`)
    process.exit(1)
  }
  const config = target.bucket
  const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', '.output', 'public')
  const files = appFiles(publicDir)
  if (!hasBuildFiles(files)) {
    console.error(`static-push: no build files under ${publicDir}/${BUILD_DIR}`)
    process.exit(1)
  }
  const unserved = unservedFiles(files)
  if (unserved.length > 0) {
    console.error(`static-push: the stylesheets of the build name files the static bucket would lack: ${unserved.join(', ')}`)
    process.exit(1)
  }
  const count = await pushAppFiles(makeS3Client(config), config.bucket, files)
  console.log(`static-push: ${count} files written to s3://${config.bucket}/`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error('static-push: the push failed', error)
    process.exit(1)
  })
}
