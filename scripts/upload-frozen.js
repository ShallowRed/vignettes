/**
 * Writes a local frozen deck bundle (.frozen/<alias>/) to s3://<bucket>/frozen/
 * <alias>/ so the deployed app can serve it from object storage. Config comes from
 * the environment (direnv/Infisical, never a repo file); S3 keys are secrets.
 *
 * With the publication key (`STATIC_PUBLISH_S3_ACCESS_KEY_ID` and
 * `STATIC_PUBLISH_S3_SECRET_ACCESS_KEY`), it publishes the bundle: the files its
 * page loads also go to the static bucket (`NUXT_STATIC_S3_BUCKET`, served at
 * `NUXT_APP_CDN_URL`) under a new secret path, and the publication mark beside
 * the bundle tells the frozen route to load them from there. `--revoke` also
 * removes the files of the previous publication, which open tabs still load.
 *
 * Usage: node scripts/upload-frozen.js <alias> [--dir <path>] [--dry-run] [--revoke]
 */
import { createReadStream, statSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3'
import { isDeckSlug } from '@vignettes/core/deck'
import { makeS3Client } from '../layers/studio/server/utils/s3-client.ts'
import { contentTypeOf } from '../layers/studio/shared/storage/content-types.ts'
import {
  frozenObjectKey,
  frozenS3ConfigFromEnv,
} from '../layers/studio/shared/storage/frozen-s3.ts'
import { isS3BucketConfigured, s3BucketConfigFromEnv } from '../layers/studio/shared/storage/s3-bucket.ts'
import {
  isLoadedBundleFile,
  newSecretPath,
  parsePublicationMark,
  PUBLICATION_MARK,
  publishedKey,
  secretPathOf,
  STATIC_S3_ENV_PREFIX,
  staticBase,
} from '../layers/studio/shared/storage/static-s3.ts'
import { pushAppFiles } from './static-push.ts'

function parseArgs(argv) {
  const args = { alias: undefined, dir: undefined, dryRun: false, revoke: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dry-run')
      args.dryRun = true
    else if (a === '--revoke')
      args.revoke = true
    else if (a === '--dir')
      args.dir = argv[++i]
    else if (!a.startsWith('--') && !args.alias)
      args.alias = a
  }
  return args
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store')
      continue
    const full = join(dir, entry.name)
    if (entry.isDirectory())
      yield* walk(full)
    else yield full
  }
}

/** The files of a bundle directory, each with its path inside the bundle. */
export async function bundleFiles(dir) {
  const files = []
  for await (const path of walk(dir))
    files.push({ path, rel: relative(dir, path).split(sep).join('/') })
  return files
}

/**
 * The static bucket a publication writes to, or none without the publication
 * key. The bucket and its address are those of the instance; the key is the
 * publication key, which the instance never holds.
 */
export function publicationTarget(env) {
  const keys = s3BucketConfigFromEnv(env, 'STATIC_PUBLISH_S3')
  if (!keys.accessKeyId && !keys.secretAccessKey)
    return undefined
  const bucket = { ...s3BucketConfigFromEnv(env, STATIC_S3_ENV_PREFIX), accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey }
  const base = staticBase(env.NUXT_APP_CDN_URL)
  if (!isS3BucketConfigured(bucket) || !base)
    throw new Error('publishing needs STATIC_PUBLISH_S3_ACCESS_KEY_ID, STATIC_PUBLISH_S3_SECRET_ACCESS_KEY, NUXT_STATIC_S3_BUCKET and an https NUXT_APP_CDN_URL')
  return { bucket, base }
}

async function readMark(client, bucket, alias) {
  let text
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: frozenObjectKey(alias, PUBLICATION_MARK) }))
    text = await res.Body.transformToString()
  }
  catch (error) {
    if (error?.name === 'NoSuchKey' || error?.$metadata?.httpStatusCode === 404)
      return undefined
    throw error
  }
  const mark = parsePublicationMark(text)
  if (!mark)
    throw new Error(`the publication mark of ${alias} is unreadable: read ${frozenObjectKey(alias, PUBLICATION_MARK)} in the private bucket before publishing again`)
  return mark
}

function writeMark(client, bucket, alias, mark) {
  return client.send(new PutObjectCommand({ Bucket: bucket, Key: frozenObjectKey(alias, PUBLICATION_MARK), Body: `${JSON.stringify(mark)}\n`, ContentType: 'application/json; charset=utf-8' }))
}

function putFile(client, bucket, key, file) {
  return client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: createReadStream(file.path), ContentLength: statSync(file.path).size, ContentType: contentTypeOf(file.rel) }))
}

/** Remove the loaded files of a publication; a key S3 did not delete fails the removal. */
async function removePublication(client, bucket, secretPath) {
  let token
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `frozen/${secretPath}/`, ContinuationToken: token }))
    const keys = (page.Contents ?? []).map(object => ({ Key: object.Key }))
    if (keys.length > 0) {
      const result = await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys } }))
      if (result?.Errors?.length)
        throw new Error(`the static bucket kept ${result.Errors.length} files of frozen/${secretPath}/ (${result.Errors[0].Code})`)
    }
    token = page.NextContinuationToken
  } while (token)
}

/**
 * Write a bundle to the private bucket and, with a publication target, publish
 * its loaded files. A pending mark comes first: the route serves the whole
 * bundle from the private bucket while it changes, and the mark keeps every
 * secret path the static bucket still holds, the new one included, so a run
 * that stops halfway leaves none unknown. The final mark comes last, once both
 * copies are complete and the earlier publications are removed.
 */
export async function uploadBundle({ alias, files, privateBucket, privateClient, publication, staticClient, revoke = false, secretPath = newSecretPath(), log = console.log }) {
  const progress = { written: 0, published: 0 }
  let pending = false
  try {
    const mark = await readMark(privateClient, privateBucket, alias)
    if (mark && !publication)
      throw new Error(`${alias} is published: write it with the publication key (STATIC_PUBLISH_S3_ACCESS_KEY_ID and STATIC_PUBLISH_S3_SECRET_ACCESS_KEY), which removes its public copy too`)
    const live = mark && secretPathOf(mark)
    const previous = mark ? [...mark.previous, ...(live ? [live] : [])] : []
    const unfinished = mark?.pending ?? []
    if (publication) {
      await writeMark(privateClient, privateBucket, alias, { base: null, previous, pending: [...unfinished, secretPath] })
      pending = true
    }

    for (const file of files) {
      await putFile(privateClient, privateBucket, frozenObjectKey(alias, file.rel), file)
      if (++progress.written % 25 === 0 || progress.written === files.length)
        log(`   private bucket: ${progress.written}/${files.length}`)
    }
    if (!publication)
      return progress

    const loaded = files.filter(file => isLoadedBundleFile(file.rel)).map(file => ({ key: publishedKey(secretPath, file.rel), path: file.path }))
    progress.published = await pushAppFiles(staticClient, publication.bucket.bucket, loaded)
    log(`   static bucket: ${progress.published}/${loaded.length}`)

    // The previous publication stays for the tabs open on it, unless revoked.
    const kept = revoke ? [] : previous.slice(-1)
    for (const path of [...previous, ...unfinished].filter(path => !kept.includes(path)))
      await removePublication(staticClient, publication.bucket.bucket, path)
    await writeMark(privateClient, privateBucket, alias, { base: `${publication.base}/frozen/${secretPath}/`, previous: kept, pending: [] })
    return progress
  }
  catch (error) {
    const resume = pending ? '; run the same command again, with the same options: the bundle is served from the private bucket meanwhile' : ''
    throw new Error(`${error?.message || error} (${progress.written} files written to the private bucket, ${progress.published} to the static bucket${resume})`, { cause: error })
  }
}

async function main() {
  const { alias, dir: dirArg, dryRun, revoke } = parseArgs(process.argv.slice(2))
  if (!alias) {
    console.error('Usage: node scripts/upload-frozen.js <alias> [--dir <path>] [--dry-run] [--revoke]')
    process.exit(2)
  }
  if (!isDeckSlug(alias)) {
    console.error(`❌ "${alias}" is not a bundle name: it may hold letters, digits, - and _`)
    process.exit(2)
  }
  const dir = dirArg ?? join('.frozen', alias)
  try {
    if (!statSync(dir).isDirectory())
      throw new Error('not a directory')
  }
  catch {
    console.error(`❌ Frozen bundle dir not found: ${dir} (run 'mise run freeze -- ${alias}' first?)`)
    process.exit(1)
  }

  const config = frozenS3ConfigFromEnv(process.env)
  const publication = publicationTarget(process.env)
  const files = await bundleFiles(dir)
  const totalBytes = files.reduce((n, f) => n + statSync(f.path).size, 0)
  console.log(
    `▶  ${alias}: ${files.length} files, ${(totalBytes / 1024 / 1024).toFixed(1)} MB → `
    + `s3://${config.bucket}/${frozenObjectKey(alias)}/${
      publication ? `, loaded files published to s3://${publication.bucket.bucket}/frozen/` : ''}`,
  )

  if (dryRun) {
    for (const f of files)
      console.log(`   [dry] ${frozenObjectKey(alias, f.rel)}${publication && isLoadedBundleFile(f.rel) ? ' (published)' : ''}`)
    console.log('✅ dry-run: nothing uploaded.')
    return
  }

  if (!isS3BucketConfigured(config)) {
    console.error(
      '❌ Missing S3 configuration. Set NUXT_FROZEN_S3_BUCKET, NUXT_FROZEN_S3_ACCESS_KEY_ID '
      + 'and NUXT_FROZEN_S3_SECRET_ACCESS_KEY (via Infisical/direnv).',
    )
    process.exit(1)
  }

  const { written, published } = await uploadBundle({
    alias,
    files,
    privateBucket: config.bucket,
    privateClient: makeS3Client(config),
    publication,
    staticClient: publication && makeS3Client(publication.bucket),
    revoke,
  })
  console.log(`✅ Uploaded ${written} objects to s3://${config.bucket}/${frozenObjectKey(alias)}/${publication ? `, published ${published} loaded files` : ''}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('❌ upload-frozen failed:', err?.message || err)
    process.exit(1)
  })
}
