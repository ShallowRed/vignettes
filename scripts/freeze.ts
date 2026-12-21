#!/usr/bin/env node
/**
 * Freeze a published deck into a static bundle and upload it.
 *
 * With `--pull <slug>`, the deck comes from the instance of `VIGNETTES_REMOTE`,
 * read with its content token: the bundle is built from a database of its own,
 * and `--replace` overwrites a bundle of the same name that holds another text.
 *
 * With `<alias>`, the deck, its alias and its bundle name come from the local
 * database.
 *
 * Both paths check the theme and the images of the deck before the build, write
 * the bundle to the private bucket of the instance and publish it to its static
 * bucket; a bundle of the same name that holds another text stops the task.
 *
 * A deck that embeds Storybook stories needs `--storybook <built-dir>`: that
 * Storybook is copied into the bundle so the embeds keep rendering.
 *
 * Usage: node scripts/freeze.ts <alias> [--storybook <dir>] [--theme <name>]
 *                               [--dry-run] [--no-upload] [--db <path>]
 *        node scripts/freeze.ts --pull <slug> [--replace] [--storybook <dir>]
 *                               [--theme <name>] [--dry-run] [--no-upload]
 */
import type { FreezeDescriptor, FreezeOptions, FreezeRegistryEntry, FreezeRun } from '@vignettes/freeze'
import type { Instance } from './lib/instance.ts'
import type { PulledDeck } from './lib/pulled-deck.ts'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { splitFrontmatter } from '@vignettes/core/deck'
import { isKnownTheme, resolveThemeName, setThemeRegistry } from '@vignettes/core/theme'
import { buildFreezeDescriptor, freezeDeck, missingDeckAssets } from '@vignettes/freeze'
import { discoverThemes, iconCollectionProblems, registryOf } from '@vignettes/nuxt/build/theme-registry'
import { databaseEnv, describeDatabase, readDatabaseConfig } from '../layers/studio/server/db/config.ts'
import { openDatabase, openDatabaseFile, singleSpace } from '../layers/studio/server/db/open.ts'
import { makeS3Client } from '../layers/studio/server/utils/s3-client.ts'
import { frozenS3ConfigFromEnv } from '../layers/studio/shared/storage/frozen-s3.ts'
import { isS3BucketConfigured } from '../layers/studio/shared/storage/s3-bucket.ts'
import { instanceFromEnv } from './lib/instance.ts'
import { hasSafeNames, isPublished, readPulledDecks, writePulledDeck } from './lib/pulled-deck.ts'
import { bundleFiles, bundleInPlace, makeRoomForBundle, otherBundle, publicationTarget, uploadBundle } from './upload-frozen.js'

type Env = Record<string, string | undefined>

/** The variables of the operator's environment that reach the build of a deck. */
const BUILD_ENV_NAMES = new Set(['PATH', 'HOME', 'USER', 'SHELL', 'TMPDIR', 'TERM', 'LANG', 'CI', 'NUXT_CONTENT_DIR'])
const BUILD_ENV_PREFIXES = ['LC_', 'XDG_', 'NODE_', 'npm_', 'PNPM_', 'COREPACK_', 'MISE_', 'NUXT_PUBLIC_']

/**
 * The environment the build of a deck starts from. The task runs with the
 * settings of the instance, its keys included, and the build starts a Nuxt
 * server: it receives the variables it needs to run, and none of these.
 */
function buildBaseEnv(env: Env): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => {
    const [name, value] = entry
    return value !== undefined && (BUILD_ENV_NAMES.has(name) || BUILD_ENV_PREFIXES.some(prefix => name.startsWith(prefix)))
  }))
}

/** The S3 client of a bucket, as `upload-frozen.js` sends its commands to it. */
interface BucketClient {
  send: (command: any) => Promise<any>
}

export interface PullOptions {
  /** The Nuxt application that builds the bundle. */
  root: string
  slug: string
  instance: Instance
  /** The operator's environment: the settings of the instance and the profile of the task. */
  env: Env
  storybookDir?: string
  themeOverride?: string
  dryRun?: boolean
  noUpload?: boolean
  replace?: boolean
  gitCommit: string
}

/** The arguments of the task: `--pull <slug>` or the `<alias>` of a deck of the local database, never both. */
export interface FreezeArgs {
  pull?: string
  alias?: string
  dbFile?: string
  storybookDir?: string
  themeOverride?: string
  dryRun: boolean
  noUpload: boolean
  replace: boolean
}

const USAGE = [
  'Usage: node scripts/freeze.ts <alias> [--storybook <dir>] [--theme <name>] [--dry-run] [--no-upload] [--db <path>]',
  '       node scripts/freeze.ts --pull <slug> [--replace] [--storybook <dir>] [--theme <name>] [--dry-run] [--no-upload]',
].join('\n')

/**
 * Read the arguments of the task; an unknown flag, an alias given with `--pull`
 * or without it, and `--replace` without `--pull`, which reads the state of the
 * deck on its instance, throw the usage.
 */
export function readFreezeArgs(args: string[]): FreezeArgs {
  let parsed
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        'pull': { type: 'string' },
        'db': { type: 'string' },
        'storybook': { type: 'string' },
        'theme': { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        'no-upload': { type: 'boolean', default: false },
        'replace': { type: 'boolean', default: false },
      },
    })
  }
  catch (error) {
    throw new Error(`${(error as Error).message}\n${USAGE}`, { cause: error })
  }
  const { values, positionals } = parsed
  const [alias, ...extra] = positionals
  if (extra.length || Boolean(values.pull) === Boolean(alias) || (values.pull && values.db) || (values.replace && !values.pull))
    throw new Error(USAGE)
  return {
    pull: values.pull,
    alias,
    dbFile: values.db,
    storybookDir: values.storybook,
    themeOverride: values.theme,
    dryRun: values['dry-run'],
    noUpload: values['no-upload'],
    replace: values.replace,
  }
}

export interface PullDeps {
  readDeck: (slug: string) => Promise<PulledDeck | null>
  build: (run: FreezeRun) => string | Promise<string>
  s3Client: (config: Parameters<typeof makeS3Client>[0]) => BucketClient
  log: (line: string) => void
}

/**
 * Read a published deck on its instance, build its bundle from a database of
 * its own, then upload and publish it. Every refusal comes before the build and
 * writes nothing to a bucket.
 */
export async function freezeFromInstance(options: PullOptions, deps: PullDeps): Promise<FreezeDescriptor> {
  const { root, slug, instance, env, storybookDir, themeOverride, dryRun = false, noUpload = false, replace = false } = options
  const { log } = deps
  const upload = !dryRun && !noUpload

  const { publication, frozen } = uploadTarget(env, upload)

  const deck = await deps.readDeck(slug)
  if (!isPublished(deck))
    throw new Error(`${instance.url} serves no published version of "${slug}"`)
  if (!deck.alias)
    throw new Error(`"${slug}" has no alias on ${instance.url}: give it one in the studio, the freeze route refuses a deck without it`)
  if (!hasSafeNames(deck))
    throw new Error(`the alias or the frozen bundle of "${slug}" holds a character other than letters, digits, - and _`)

  const { descriptor, frontmatter } = prepareFreeze(root, deck, { slug, alias: deck.alias, frozenBundle: deck.frozenBundle ?? undefined }, { themeOverride, storybookDir, env, log })
  const { bundle } = descriptor

  const privateClient = upload ? deps.s3Client(frozen) : undefined
  const inPlace = await checkBundleInPlace(privateClient, frozen.bucket, { bundle, slug, raw: deck.raw, replace })

  log(`Freeze "${descriptor.alias}" from ${instance.url}${dryRun ? ' (dry run)' : ''}`)
  log(`  deck       ${slug}${descriptor.theme ? ` (theme ${descriptor.theme})` : ''}`)
  log(`  bundle     ${descriptor.hostDir} → frozen/${bundle}/${inPlace === 'other' ? ' (replaced)' : ''}`)
  log(`  code       ${options.gitCommit}`)
  if (dryRun) {
    log('\n(dry run: nothing executed)')
    return descriptor
  }

  const dir = mkdtempSync(join(tmpdir(), 'freeze-db-'))
  let outDir: string
  try {
    const database = { driver: 'sqlite', path: join(dir, 'build.db') } as const
    const opened = await openDatabase(database)
    try {
      await opened.migrateSchema()
      await opened.migrateData()
      await writePulledDeck(opened.inSpace(await singleSpace(opened)).archive, deck, { project: null, by: 'freeze', at: new Date() })
    }
    finally {
      await opened.close()
    }
    outDir = await deps.build({
      root,
      descriptor,
      raw: deck.raw,
      storybookDir,
      contentDir: env.NUXT_CONTENT_DIR,
      env: databaseEnv(database),
      baseEnv: buildBaseEnv(env),
      provenance: { storybook: frontmatter.storybook ?? null, gitCommit: options.gitCommit, instance: instance.url },
      log,
    })
  }
  finally {
    rmSync(dir, { recursive: true, force: true })
  }

  await uploadBuilt(outDir, { bundle, slug, raw: deck.raw, replace }, { frozen, publication, privateClient, s3Client: deps.s3Client, env, log })

  for (const line of flipLifecycle(descriptor, instance.url))
    log(line)
  return descriptor
}

export interface DatabaseDeps {
  build: (run: FreezeRun) => string | Promise<string>
  s3Client: (config: Parameters<typeof makeS3Client>[0]) => BucketClient
  log: (line: string) => void
}

/** The deck of the local database, as the task reads it without `--pull`. */
export async function freezeFromDatabase(
  root: string,
  { alias, dbFile, storybookDir, themeOverride, dryRun, noUpload }: FreezeArgs & { alias: string },
  env: Env,
  deps: DatabaseDeps,
) {
  const { log } = deps
  const upload = !dryRun && !noUpload
  const { publication, frozen } = uploadTarget(env, upload)
  const database = databaseConfig(root, dbFile, env)

  const opened = await openDatabaseFile(database, { readonly: true })
  const { archive } = opened.inSpace(await singleSpace(opened))
  const decks = await archive.decks()
  // The alias is the canonical one of a deck, a historical one, or the slug itself.
  const historical = (await archive.aliases()).find(row => row.alias === alias)
  // The build opens the database next, and PGlite takes one process at a time.
  await opened.close()
  const target = decks.find(row => row.alias === alias || row.slug === alias)
    ?? decks.find(row => row.slug === historical?.slug)
  if (!target)
    throw new Error(`no deck answers to "${alias}" in ${describeDatabase(database)}`)
  const slug = target.slug
  const served = decks.find(row => row.slug === slug && !row.trashed)
  if (served?.raw == null)
    throw new Error(`deck "${slug}" has no published version in ${describeDatabase(database)}`)
  const deck = { theme: served.theme, raw: served.raw }

  const { descriptor, frontmatter } = prepareFreeze(root, deck, { slug, alias, frozenBundle: target.frozenBundle ?? undefined }, { themeOverride, storybookDir, env, log })
  const { bundle } = descriptor
  // This path reads no instance: it never replaces a bundle of another text, and stops before the build.
  const privateClient = upload ? deps.s3Client(frozen) : undefined
  await checkBundleInPlace(privateClient, frozen.bucket, { bundle, slug, raw: deck.raw, replace: false })

  printPlan(descriptor, { dryRun, upload, storybookDir, storybook: frontmatter.storybook }, log)
  if (dryRun) {
    log('\n(dry run: nothing executed)')
    return descriptor
  }

  const outDir = await deps.build({
    root,
    descriptor,
    raw: deck.raw,
    storybookDir,
    contentDir: env.NUXT_CONTENT_DIR,
    env: databaseEnv(database),
    baseEnv: buildBaseEnv(env),
    provenance: { storybook: frontmatter.storybook ?? null, gitCommit: gitCommit(root) },
    log,
  })
  await uploadBuilt(outDir, { bundle, slug, raw: deck.raw, replace: false }, { frozen, publication, privateClient, s3Client: deps.s3Client, env, log })

  for (const line of flipLifecycle(descriptor))
    log(line)
  log(`\n✓ bundle ${bundle} built for ${descriptor.alias}, served at ${descriptor.servedUrl} once frozen`)
  return descriptor
}

/**
 * The checks and the descriptor both paths share: the themes of the checkout
 * and of the content directory, the theme of the deck or of the instance, refused
 * when the checkout lacks it, and the images of the content directory the bundle
 * would miss. The bundle links one stylesheet and has no runtime to resolve
 * aliases, so the theme name is resolved here: a deck on `dsfr` aliased to a
 * brand freezes with the brand, as the live deck renders.
 */
function prepareFreeze(
  root: string,
  deck: { raw: string, theme?: string | null },
  entry: FreezeRegistryEntry,
  { themeOverride, storybookDir, env, log }: { themeOverride?: string, storybookDir?: string, env: Env, log: (line: string) => void },
) {
  const frontmatter = splitFrontmatter(deck.raw).data as { theme?: string, storybook?: string }
  const themes = discoverThemes(root, env.NUXT_CONTENT_DIR)
  for (const problem of iconCollectionProblems(themes))
    log(`⚠ ${problem}`)
  setThemeRegistry(registryOf(themes))
  const named = themeOverride ?? deck.theme ?? frontmatter.theme ?? env.NUXT_PUBLIC_DEFAULT_THEME
  if (named && !isKnownTheme(named))
    throw new Error(`the theme "${named}" of "${entry.slug}" is unknown to this checkout: update it, or set NUXT_CONTENT_DIR to the content directory that holds it`)
  const missing = missingDeckAssets(root, deck.raw, env.NUXT_CONTENT_DIR)
  if (missing.length)
    throw new Error(`the bundle would miss ${missing.join(', ')}: add them to ${env.NUXT_CONTENT_DIR || 'presentations'}/assets, or set NUXT_CONTENT_DIR to the content directory that holds them`)
  const descriptor = describeFreeze(root, entry, { theme: resolveThemeName(named), storybookDir, storybook: frontmatter.storybook }, log)
  return { descriptor, frontmatter }
}

/** The buckets a freeze writes to; the upload needs the private bucket. */
function uploadTarget(env: Env, upload: boolean) {
  const publication = publicationTarget(env, { upload })
  const frozen = frozenS3ConfigFromEnv(env)
  if (upload && !isS3BucketConfigured(frozen))
    throw new Error('the upload needs the private bucket of the instance: NUXT_FROZEN_S3_BUCKET, NUXT_FROZEN_S3_ACCESS_KEY_ID and NUXT_FROZEN_S3_SECRET_ACCESS_KEY')
  return { publication, frozen }
}

/** The bundle in place before the build; one of another text stops the task, unless `replace`. */
async function checkBundleInPlace(client: BucketClient | undefined, bucket: string, { bundle, slug, raw, replace }: { bundle: string, slug: string, raw: string, replace: boolean }) {
  const inPlace = client ? await bundleInPlace(client, bucket, bundle, slug, raw) : undefined
  if (inPlace === 'other' && !replace)
    throw new Error(otherBundle(bundle))
  return inPlace
}

/**
 * Upload a built bundle to the private bucket of the instance and publish it,
 * or name the command that does it later when the task does not upload. The
 * build takes minutes: the bundle in place is read again just before the upload.
 */
async function uploadBuilt(
  outDir: string,
  { bundle, slug, raw, replace }: { bundle: string, slug: string, raw: string, replace: boolean },
  { frozen, publication, privateClient, s3Client, env, log }: {
    frozen: ReturnType<typeof uploadTarget>['frozen']
    publication: ReturnType<typeof uploadTarget>['publication']
    privateClient?: BucketClient
    s3Client: (config: Parameters<typeof makeS3Client>[0]) => BucketClient
    env: Env
    log: (line: string) => void
  },
) {
  const push = `${env.MISE_ENV ? `MISE_ENV=${env.MISE_ENV} ` : ''}mise run freeze:push -- ${bundle}`
  if (!privateClient) {
    log(`   publish later with: ${push}`)
    return
  }
  await makeRoomForBundle(privateClient, frozen.bucket, bundle, slug, raw, { replace })
  try {
    await uploadBundle({
      alias: bundle,
      files: await bundleFiles(outDir),
      privateBucket: frozen.bucket,
      privateClient,
      publication,
      staticClient: publication && s3Client(publication.bucket),
      log,
    })
  }
  catch (error) {
    throw new Error(`${(error as Error).message}\n  upload the built bundle again, with the same profile: ${push}`, { cause: error })
  }
}

/**
 * The freeze of a deck, once its theme is resolved. A deck that embeds Storybook
 * stories without `--storybook` gets a warning; a `--storybook` directory that
 * does not exist stops the task.
 */
function describeFreeze(
  root: string,
  entry: FreezeRegistryEntry,
  { storybook, ...options }: FreezeOptions & { storybook?: string },
  warn: (line: string) => void,
): FreezeDescriptor {
  const { storybookDir } = options
  const descriptor = buildFreezeDescriptor(entry, options)
  if (storybook && !storybookDir) {
    warn(`⚠ the deck embeds Storybook stories (${storybook}) but no --storybook <dir> was given:`)
    warn('  the bundle would carry dead iframes. Build that Storybook first, or freeze another deck.')
  }
  if (storybookDir && !existsSync(join(root, storybookDir)) && !existsSync(storybookDir))
    throw new Error(`Storybook build not found: ${storybookDir}`)
  return descriptor
}

/** The second gesture, which an owner or an editor of the deck makes once the bundle is published. */
function flipLifecycle(d: FreezeDescriptor, instance?: string): string[] {
  return [
    `\n▶ flip-lifecycle: once the bundle is published, an owner or an editor of the deck runs ${d.freezeCommand}${instance ? ` --instance ${instance}` : ''}`,
    `  so /p/${d.alias} redirects to ${d.servedUrl}`,
  ]
}

/**
 * The database the deck comes from, which the build reads too: the SQLite file
 * of `--db`, or the one the environment names. A path given names its file from
 * the current directory; a default one is in the repository.
 */
function databaseConfig(root: string, dbFile: string | undefined, processEnv: Env) {
  const env = dbFile ? { ...processEnv, NUXT_DATABASE_DRIVER: 'sqlite', NUXT_DB_PATH: dbFile } : processEnv
  const config = readDatabaseConfig(env)
  if (config.driver === 'sqlite')
    return { ...config, path: resolve(env.NUXT_DB_PATH ? process.cwd() : root, config.path) }
  if (config.driver === 'pglite')
    return { ...config, dir: resolve(env.NUXT_PGLITE_DIR ? process.cwd() : root, config.dir) }
  return config
}

function gitCommit(root: string): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  }
  catch {
    return 'unknown'
  }
}

function printPlan(d: FreezeDescriptor, { dryRun, upload, storybookDir, storybook }: { dryRun: boolean, upload: boolean, storybookDir?: string, storybook?: string }, log: (line: string) => void) {
  log(`Freeze "${d.alias}"${dryRun ? ' (dry run)' : ''}`)
  log(`  deck       ${d.slug}${d.theme ? ` (theme ${d.theme})` : ''}`)
  log(`  bundle     ${d.hostDir} → frozen/${d.bundle}/`)
  log(`  served at  ${d.servedUrl}`)
  log(`  storybook  ${storybookDir ?? (storybook ? 'MISSING (--storybook)' : 'none')}`)
  for (const s of d.steps) {
    // The task uploads the bundle itself, after the build.
    if (s.id === 'flip-lifecycle')
      log(`    [${upload ? 'x' : ' '}] upload-bundle`)
    log(`    [${s.enabled ? 'x' : ' '}] ${s.id}`)
  }
}

function fail(message: string): never {
  console.error(`✗ ${message}`)
  process.exit(1)
}

async function main() {
  const root = import.meta.dirname ? join(import.meta.dirname, '..') : process.cwd()
  let args: FreezeArgs
  try {
    args = readFreezeArgs(process.argv.slice(2))
  }
  catch (error) {
    console.error((error as Error).message)
    process.exit(2)
  }
  const { pull, alias } = args
  if (!pull) {
    await freezeFromDatabase(root, { ...args, alias: alias! }, process.env, { build: freezeDeck, s3Client: makeS3Client, log: console.log })
    return
  }

  const instance = instanceFromEnv(false)
  await freezeFromInstance({
    root,
    slug: pull,
    instance,
    env: process.env,
    storybookDir: args.storybookDir,
    themeOverride: args.themeOverride,
    dryRun: args.dryRun,
    noUpload: args.noUpload,
    replace: args.replace,
    gitCommit: gitCommit(root),
  }, {
    readDeck: async slug => (await readPulledDecks(instance, [slug]))[0] ?? null,
    build: freezeDeck,
    s3Client: makeS3Client,
    log: console.log,
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: Error) => fail(error.message))
}
