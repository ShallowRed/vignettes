// The static bucket: a public bucket that serves the app files of an instance
// whose router limits the requests a container may queue. Its directories,
// the address of its objects and their headers.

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
  return 'public, max-age=31536000, immutable'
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
