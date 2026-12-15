import { inject } from 'vue'
import { DECK_IMAGE_URL } from '../config/injection-keys.ts'

/**
 * The address the browser loads for an image source of a deck: the one `resolve`
 * gives, or else the source, with `baseURL` in front of an absolute path. The
 * attributes and the frontmatter of a deck may leave a source out or write a
 * value that is not a string, which is returned as it is.
 */
export function deckImageUrl<Source>(src: Source, { baseURL = '/', resolve }: { baseURL?: string, resolve?: (src: string) => string | undefined }): string | Source {
  if (typeof src !== 'string')
    return src
  const resolved = resolve?.(src)
  if (resolved !== undefined)
    return resolved
  if (!src.startsWith('/') || src.startsWith('//'))
    return src
  const base = `/${baseURL.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/')
  return base === '/' || src.startsWith(base) ? src : `${base}${src.slice(1)}`
}

/**
 * `deckImageUrl` with the resolver of the host (`DECK_IMAGE_URL`). The prose
 * image gives the `app.baseURL` of the host, as the one of MDC does. The other
 * images keep the path of the deck, which `rebaseAssetUrls` makes relative in a
 * frozen bundle.
 */
export function useDeckImageUrl(baseURL?: string): <Source>(src: Source) => string | Source {
  const resolve = inject(DECK_IMAGE_URL, undefined)
  return src => deckImageUrl(src, { baseURL, resolve })
}
