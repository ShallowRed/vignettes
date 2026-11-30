// The static bucket: a public bucket that serves the app files of an instance
// whose router limits the requests a container may queue. Its directories,
// the address of its objects and their headers.

/** The directory of `.output/public` that holds the build, and that of the fonts of @nuxt/fonts. */
export const BUILD_DIR = '_nuxt'
export const FONTS_DIR = '_fonts'

/** The directories of `.output/public` the pages load from the static url. */
export const APP_FILE_DIRS = [BUILD_DIR, FONTS_DIR]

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

/** The build manifest Nuxt polls to detect a newer build: its name carries no hash. */
const LATEST_BUILD = `${BUILD_DIR}/builds/latest.json`

/**
 * The `Cache-Control` of an object of the static bucket. Every file the build
 * writes carries its hash or its build id in its name, and stays valid for a
 * year; `latest.json` changes with each build.
 */
export function cacheControlOf(key: string): string {
  return staticObjectKey(key) === LATEST_BUILD ? 'no-cache' : 'public, max-age=31536000, immutable'
}
