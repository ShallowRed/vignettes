import { LOCAL_HTTP_HOSTS } from '@vignettes/core/deck'
import { SPEAKER_VIEW_SCRIPT_HASHES } from '@vignettes/core/render'
import { BUILD_DIR, FONTS_DIR, PUBLIC_FONTS_DIR, staticBase } from '../../shared/storage/static-s3.ts'

/** The pages that may show a response in a frame: those of its own origin, none, or those of the studio by its origin. */
type FrameAncestors = '\'self\'' | '\'none\'' | `http${string}`

/** The directives of every response. */
function baseDirectives(ancestors: FrameAncestors) {
  return [
    `frame-ancestors ${ancestors}`,
    'base-uri \'self\'',
    'object-src \'none\'',
    'form-action \'self\'',
  ]
}

/**
 * The headers of every response, set by the `/**` route rule. A rendered page
 * replaces this `Content-Security-Policy` with `pagePolicy`, and a route that
 * serves user files with a narrower one. A page that another site opens gets no
 * handle on its window (`Cross-Origin-Opener-Policy`), and neither the studio
 * nor a frame of a deck may ask for the camera, the microphone, the location or
 * a capture of the screen (`Permissions-Policy`).
 */
export const SECURITY_HEADERS = {
  'Content-Security-Policy': baseDirectives('\'self\'').join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), display-capture=()',
}

/** Two years, for the host and its subdomains: each of them must answer over https. */
export const STRICT_TRANSPORT_SECURITY = 'max-age=63072000; includeSubDomains'

/**
 * A deck may embed a page, an image or a video served on the presenter's
 * machine, such as a Storybook in development. The editor warns about the
 * other `http:` addresses (`isRefusedEmbedUrl`).
 */
const LOCAL = LOCAL_HTTP_HOSTS.map(host => `http://${host}:*`).join(' ')

/** The frames of a deck: any https page. */
const DECK_FRAMES = `'self' https: ${LOCAL}`

/** The paths of the static origin a page loads its build and its fonts from. */
export interface StaticAssetSources {
  build: string
  fonts: string[]
}

/**
 * The sources of the static origin, when the build serves its files from one
 * (`app.cdnURL`): the build directory under that URL, and the two fonts
 * directories the stylesheets of @nuxt/fonts point to, `../_fonts/` and
 * `../themes/dsfr/fonts/`.
 */
export function staticAssetSources(cdnURL: string | undefined): StaticAssetSources | undefined {
  const base = staticBase(cdnURL)
  return base ? { build: `${base}/${BUILD_DIR}/`, fonts: [`${base}/${FONTS_DIR}/`, `${base}/${PUBLIC_FONTS_DIR}/`] } : undefined
}

/**
 * The policy of a rendered page. A deck embeds any https page (`::Iframe`, a
 * Storybook story) and any https image or video, and the editor previews the
 * deck as it is typed, in the page the studio loaded first: the frames, images
 * and media accept any https origin. The scripts of the page are the build's
 * and the inline ones the renderer writes, which carry the nonce of the
 * response. zod tries `new Function` when it builds its first object schema,
 * which `#shared/access` does as its module loads, before any plugin could set
 * `jitless`: hence `'unsafe-eval'`. Without it, zod catches the refused probe
 * and parses without its compiled path, and every page reports a violation.
 * A page reaches its own origin and the telemetry services of the instance,
 * which it calls by `fetch` and whose scripts it never loads. When the build
 * serves its files from a static origin, the page loads its scripts, its
 * stylesheets and the build manifests from the build directory there, and its
 * fonts from the fonts directories and the build directory there: the sources
 * name these paths only.
 * Firefox checks a `<link rel="prefetch">` against `default-src`, which names
 * the build directory too.
 *
 * `ancestors` is `'self'` for the page of a deck, which another deck may embed,
 * the origin of the studio for the editor, and `'none'` for a page of the studio:
 * a deck shown in the editor could otherwise place a page of its reader's account
 * under a click. To let another site frame a deck, add its origin there.
 *
 * `frames` is the deck origin for a page of the studio, which shows the editor
 * alone in a frame: a link of a deck cannot bring another site there.
 */
export function pagePolicy(nonce: string, telemetryOrigins: string[], { ancestors, frames = DECK_FRAMES }: { ancestors: FrameAncestors, frames?: string }, staticSources?: StaticAssetSources): string {
  const build = staticSources ? [staticSources.build] : []
  const fonts = staticSources ? staticSources.fonts : []
  return [
    ['default-src', '\'self\'', ...build].join(' '),
    ['script-src', '\'self\'', ...build, `'nonce-${nonce}'`, ...Object.values(SPEAKER_VIEW_SCRIPT_HASHES).map(hash => `'${hash}'`), '\'unsafe-eval\''].join(' '),
    ['style-src', '\'self\'', ...build, '\'unsafe-inline\''].join(' '),
    `img-src 'self' data: blob: https: ${LOCAL}`,
    ['font-src', '\'self\'', ...build, ...fonts, 'data:'].join(' '),
    `media-src 'self' blob: https: ${LOCAL}`,
    `frame-src ${frames}`,
    ['connect-src', '\'self\'', ...build, ...telemetryOrigins].join(' '),
    'worker-src \'self\' blob:',
    ...baseDirectives(ancestors),
  ].join('; ')
}
