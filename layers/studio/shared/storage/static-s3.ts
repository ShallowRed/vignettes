// The static bucket: a public bucket that serves the app files of an instance
// whose router limits the requests a container may queue, and the files a
// published frozen bundle loads. Its directories, the address of its objects
// and their headers.
import { DECK_ASSET_PREFIXES } from '@vignettes/core/deck-assets'
import { BUNDLE_STORYBOOK_DIR } from '@vignettes/freeze/descriptor'

/** The directory of `.output/public` that holds the build, and that of the fonts of @nuxt/fonts. */
export const BUILD_DIR = '_nuxt'
export const FONTS_DIR = '_fonts'

/**
 * The fonts of the public folder that the stylesheets of the build name: the
 * local provider of @nuxt/fonts keeps their path, and Nuxt serves the public
 * folder from the static url (https://nuxt.com/docs/api/nuxt-config#cdnurl).
 */
export const PUBLIC_FONTS_DIR = 'themes/dsfr/fonts'

/** The directories of `.output/public` the pages load from the static url. */
export const APP_FILE_DIRS = [BUILD_DIR, FONTS_DIR, PUBLIC_FONTS_DIR]

/** The variables of the static bucket start with this prefix (`NUXT_STATIC_S3_BUCKET`…). */
export const STATIC_S3_ENV_PREFIX = 'NUXT_STATIC_S3'

/**
 * The static url (`NUXT_APP_CDN_URL`) without its trailing slash, when it is an
 * https address; none otherwise, since the page policy would refuse every file
 * it names.
 */
export function staticBase(cdnURL: string | undefined): string | undefined {
  let url: URL
  try {
    url = new URL(cdnURL ?? '')
  }
  catch {
    return undefined
  }
  if (url.protocol !== 'https:')
    return undefined
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '')
}

/** Object key of a file of `.output/public`: its path, without empty segments. */
export function staticObjectKey(path: string): string {
  return path.split('/').filter(Boolean).join('/')
}

/** The object key of the manifest of a build. */
export function buildManifestKey(buildId: string): string {
  return `${BUILD_DIR}/builds/meta/${buildId}.json`
}

/** The `Cache-Control` of a file whose name changes with its content: a build file, or a loaded file under its secret path. */
const IMMUTABLE = 'public, max-age=31536000, immutable'

/** The build manifest Nuxt polls to detect a newer build: its name carries no hash. */
const LATEST_BUILD = `${BUILD_DIR}/builds/latest.json`

/**
 * The `Cache-Control` of an object of the static bucket. Every file the build
 * writes carries its hash or its build id in its name, and stays valid for a
 * year; `latest.json` changes with each build, and a font of the public folder
 * keeps its name when it changes.
 */
export function cacheControlOf(key: string): string {
  const path = staticObjectKey(key)
  if (path === LATEST_BUILD)
    return 'no-cache'
  if (path.startsWith(`${PUBLIC_FONTS_DIR}/`))
    return 'public, max-age=86400'
  return IMMUTABLE
}

/**
 * The files of the public folder that a stylesheet of the build names outside
 * the app file directories, by a relative `url(../…)` or a root `url(/…)`: the
 * browser resolves both against the stylesheet, served from the static url,
 * and neither the bucket nor the page policy has these files.
 */
export function unservedReferences(css: string): string[] {
  const outside = new Set<string>()
  for (const [, ref] of css.matchAll(/url\(\s*["']?(?:\.\.\/|\/(?!\/))([^"')?#\s]+)/g)) {
    if (!APP_FILE_DIRS.some(dir => ref!.startsWith(`${dir}/`)))
      outside.add(ref!)
  }
  return [...outside]
}

/** The directories of a frozen bundle whose files its page loads, beside the stylesheets and the fonts of `_nuxt/`. */
const LOADED_BUNDLE_DIRS = [FONTS_DIR, 'reveal', 'themes', BUNDLE_STORYBOOK_DIR, ...DECK_ASSET_PREFIXES]

/**
 * Whether a file of a frozen bundle goes to the static bucket when the bundle
 * is published: a file its page loads. The page itself, the build manifests and
 * the source of the deck stay in the private bucket, behind the access gate.
 */
export function isLoadedBundleFile(path: string): boolean {
  const key = staticObjectKey(path)
  if (key.startsWith(`${BUILD_DIR}/`))
    return !key.slice(BUILD_DIR.length + 1).includes('/') && /\.(?:css|woff2)$/.test(key)
  return LOADED_BUNDLE_DIRS.some(dir => key.startsWith(`${dir}/`))
}

/**
 * The publication mark of a frozen bundle, kept in the private bucket beside
 * the bundle. `base` is the address of its loaded files in the static bucket,
 * or null while a publication runs or after it failed: the route then serves
 * the whole bundle from the private bucket. `previous` and `pending` hold the
 * secret paths still present in the static bucket, so that a publication that
 * stops halfway leaves none of them unknown.
 */
export interface PublicationMark {
  base: string | null
  previous: string[]
  pending: string[]
}

/** The name of the publication mark inside the folder of its bundle. */
export const PUBLICATION_MARK = 'static-base'

const SECRET_PATH = /^[\w-]{22}$/

/** 128 random bits in base64url: the secret path of one publication. */
export function newSecretPath(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

/** The secret path a mark serves its loaded files under, or none while it is pending. */
export function secretPathOf(mark: PublicationMark): string | undefined {
  return mark.base?.replace(/\/$/, '').split('/').pop()
}

/** The prefix of the loaded files of a publication in the static bucket. */
export function publishedPrefix(secretPath: string): string {
  return `frozen/${secretPath}/`
}

/** The object key of the loaded files of a publication in the static bucket. */
export function publishedKey(secretPath: string, path: string): string {
  return `${publishedPrefix(secretPath)}${staticObjectKey(path)}`
}

/** A mark read back, or none when it is not a mark: an https address under `frozen/<secret path>/` or null, and lists of secret paths. */
export function parsePublicationMark(text: string): PublicationMark | undefined {
  let mark: Partial<Record<keyof PublicationMark, unknown>>
  try {
    mark = JSON.parse(text)
  }
  catch {
    return undefined
  }
  if (typeof mark !== 'object' || mark === null)
    return undefined
  const isPaths = (value: unknown): value is string[] => Array.isArray(value) && value.every(path => typeof path === 'string' && SECRET_PATH.test(path))
  const pending = mark.pending ?? []
  if (!isPaths(mark.previous) || !isPaths(pending))
    return undefined
  if (mark.base === null)
    return { base: null, previous: mark.previous, pending }
  const base = staticBase(typeof mark.base === 'string' ? mark.base : undefined)
  const secretPath = base?.split('/').pop() ?? ''
  if (!base || !`${base}/`.endsWith(`/${publishedPrefix(secretPath)}`) || !SECRET_PATH.test(secretPath))
    return undefined
  return { base: `${base}/`, previous: mark.previous, pending }
}
