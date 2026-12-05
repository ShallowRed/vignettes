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
 * A bundle of the same name that holds another text stops the upload, unless
 * `--replace`, which removes it first and keeps its publication mark; it takes
 * a bundle read on its instance with `mise run freeze -- --pull`.
 *
 * Usage: node scripts/upload-frozen.js <alias> [--dir <path>] [--dry-run] [--revoke] [--replace]
 */
import { createReadStream, readFileSync, statSync } from 'node:fs'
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
  publishedPrefix,
  secretPathOf,
  STATIC_S3_ENV_PREFIX,
  staticBase,
} from '../layers/studio/shared/storage/static-s3.ts'
import { pushAppFiles } from './static-push.ts'

function parseArgs(argv) {
  const args = { alias: undefined, dir: undefined, dryRun: false, revoke: false, replace: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dry-run')
      args.dryRun = true
    else if (a === '--revoke')
      args.revoke = true
    else if (a === '--replace')
      args.replace = true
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
 * key. The bucket and its address are those of the instance, which sets both or
 * neither; the key is the publication key, which the instance never holds. An
 * upload to an instance that has a static bucket needs that key: without it, the
 * bundle would stay unpublished.
 */
export function publicationTarget(env, { upload = true } = {}) {
  const staticBucket = env.NUXT_STATIC_S3_BUCKET?.trim()
  const cdn = env.NUXT_APP_CDN_URL?.trim()
  if (Boolean(staticBucket) !== Boolean(cdn))
    throw new Error('NUXT_STATIC_S3_BUCKET and NUXT_APP_CDN_URL go together: set both for an instance that has a static bucket, neither otherwise')
  const keys = s3BucketConfigFromEnv(env, 'STATIC_PUBLISH_S3')
  if (!keys.accessKeyId && !keys.secretAccessKey) {
    if (staticBucket && upload)
      throw new Error(`the instance publishes from the static bucket ${staticBucket}: an upload needs the publication key, STATIC_PUBLISH_S3_ACCESS_KEY_ID and STATIC_PUBLISH_S3_SECRET_ACCESS_KEY`)
    return undefined
  }
  const bucket = { ...s3BucketConfigFromEnv(env, STATIC_S3_ENV_PREFIX), accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey }
  const base = staticBase(cdn)
  if (!isS3BucketConfigured(bucket) || !base)
    throw new Error('publishing needs STATIC_PUBLISH_S3_ACCESS_KEY_ID, STATIC_PUBLISH_S3_SECRET_ACCESS_KEY, NUXT_STATIC_S3_BUCKET and an https NUXT_APP_CDN_URL')
  return { bucket, base }
}

/**
 * What the private bucket holds under `frozen/<bundle>/`: `none` when it holds
 * nothing but a publication mark, `same` when its `source/<slug>.md` is this text, `other` otherwise,
 * the bundle of another text or of another deck.
 */
export async function bundleInPlace(client, bucket, bundle, slug, raw) {
  const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `${frozenObjectKey(bundle)}/`, MaxKeys: 2 }))
  const keys = (page.Contents ?? []).map(object => object.Key)
  // A mark alone is what an upload that stopped before its first file leaves.
  if (keys.every(key => key === frozenObjectKey(bundle, PUBLICATION_MARK)))
    return 'none'
  const source = await readObject(client, bucket, frozenObjectKey(bundle, 'source', `${slug}.md`))
  return source !== undefined && source === raw ? 'same' : 'other'
}

/**
 * Make room for a bundle in the private bucket: `none` and `same` leave it as
 * it is; `other` is refused, and with `replace` its objects are removed, except
 * the publication mark that the upload reads to keep the secret paths of the
 * earlier publications.
 */
export async function makeRoomForBundle(client, bucket, bundle, slug, raw, { replace = false } = {}) {
  const place = await bundleInPlace(client, bucket, bundle, slug, raw)
  if (place === 'other' && !replace)
    throw new Error(otherBundle(bundle))
  if (place === 'other')
    await deleteUnder(client, bucket, `${frozenObjectKey(bundle)}/`, { keep: [frozenObjectKey(bundle, PUBLICATION_MARK)], label: 'private bucket' })
  return place
}

/** Why a bundle in place stops the upload. */
export function otherBundle(bundle) {
  return `the private bucket holds another bundle under ${frozenObjectKey(bundle)}/, of another text or another deck, perhaps served by an instance that shares the bucket: overwrite it with --replace, for a bundle built with mise run freeze -- --pull <slug>`
}

/** Remove the objects under a prefix, except the keys kept; a key S3 did not delete fails the removal. */
async function deleteUnder(client, bucket, prefix, { keep = [], label }) {
  let token
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }))
    const keys = (page.Contents ?? []).filter(object => !keep.includes(object.Key)).map(object => ({ Key: object.Key }))
    if (keys.length > 0) {
      const result = await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys } }))
      if (result?.Errors?.length)
        throw new Error(`the ${label} kept ${result.Errors.length} files of ${prefix} (${result.Errors[0].Code})`)
    }
    token = page.NextContinuationToken
  } while (token)
}

/**
 * Refuse a bundle built from the deck of another instance than `VIGNETTES_REMOTE`:
 * its provenance names the instance it was read on. `replace` overwrites a
 * bundle in place only for a bundle read on its instance, whose task compared
 * the deck there.
 */
export function checkProvenance(dir, env, { replace = false } = {}) {
  const provenance = readProvenance(dir)
  if (!provenance?.instance) {
    if (replace)
      throw new Error('--replace overwrites a bundle in place only for a bundle read on its instance: build it with mise run freeze -- --pull <slug> --replace')
    return
  }
  const remote = env.VIGNETTES_REMOTE?.trim().replace(/\/$/, '')
  if (provenance.instance !== remote)
    throw new Error(`the bundle was built from ${provenance.instance}, and VIGNETTES_REMOTE names ${remote || 'no instance'}: upload it with the profile of ${provenance.instance}`)
}

function readProvenance(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'source', 'provenance.json'), 'utf8'))
  }
  catch {
    return undefined
  }
}

/** The deck a built bundle holds: the slug its provenance names, the bundle name otherwise, and its markdown. */
export function builtText(dir, bundle) {
  const slug = readProvenance(dir)?.slug ?? bundle
  try {
    return { slug, raw: readFileSync(join(dir, 'source', `${slug}.md`), 'utf8') }
  }
  catch {
    return { slug, raw: undefined }
  }
}

async function readObject(client, bucket, key) {
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
    return await res.Body.transformToString()
  }
  catch (error) {
    if (error?.name === 'NoSuchKey' || error?.$metadata?.httpStatusCode === 404)
      return undefined
    throw error
  }
}

async function readMark(client, bucket, alias) {
  const text = await readObject(client, bucket, frozenObjectKey(alias, PUBLICATION_MARK))
  if (text === undefined)
    return undefined
  const mark = parsePublicationMark(text)
  if (!mark)
    throw new Error(`the publication mark of ${alias} is unreadable: read ${frozenObjectKey(alias, PUBLICATION_MARK)} in the private bucket before publishing again`)
  return mark
}

function writeMark(client, bucket, alias, mark) {
  return client.send(new PutObjectCommand({ Bucket: bucket, Key: frozenObjectKey(alias, PUBLICATION_MARK), Body: `${JSON.stringify(mark)}\n`, ContentType: 'application/json; charset=utf-8' }))
}

/** The markdown of a bundle, `source/<slug>.md`. */
function isDeckText(file) {
  return /^source\/[^/]+\.md$/.test(file.rel)
}

function putFile(client, bucket, key, file) {
  return client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: createReadStream(file.path), ContentLength: statSync(file.path).size, ContentType: contentTypeOf(file.rel) }))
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

    // The text comes first: a run that stops later leaves a bundle in place of the same text, which the next run resumes.
    const ordered = [...files.filter(isDeckText), ...files.filter(file => !isDeckText(file))]
    for (const file of ordered) {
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
      await deleteUnder(staticClient, publication.bucket.bucket, publishedPrefix(path), { label: 'static bucket' })
    await writeMark(privateClient, privateBucket, alias, { base: `${publication.base}/${publishedPrefix(secretPath)}`, previous: kept, pending: [] })
    return progress
  }
  catch (error) {
    const resume = pending ? '; run the same command again, with the same options: the bundle is served from the private bucket meanwhile' : ''
    throw new Error(`${error?.message || error} (${progress.written} files written to the private bucket, ${progress.published} to the static bucket${resume})`, { cause: error })
  }
}

async function main() {
  const { alias, dir: dirArg, dryRun, revoke, replace } = parseArgs(process.argv.slice(2))
  if (!alias) {
    console.error('Usage: node scripts/upload-frozen.js <alias> [--dir <path>] [--dry-run] [--revoke] [--replace]')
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
  checkProvenance(dir, process.env, { replace })
  const publication = publicationTarget(process.env, { upload: !dryRun })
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

  const privateClient = makeS3Client(config)
  const { slug, raw } = builtText(dir, alias)
  await makeRoomForBundle(privateClient, config.bucket, alias, slug, raw, { replace })
  const { written, published } = await uploadBundle({
    alias,
    files,
    privateBucket: config.bucket,
    privateClient,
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
