import { useRuntimeConfig } from '#imports'

/**
 * The address the browser loads for an image source of a deck: an absolute path
 * takes the `app.baseURL` of the host in front, as the prose image of MDC does,
 * which a frozen bundle served under its own path requires.
 */
export function deckImageUrl(src: string, { baseURL }: { baseURL: string }): string {
  if (!src.startsWith('/') || src.startsWith('//'))
    return src
  const base = `/${baseURL.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/')
  return base === '/' || src.startsWith(base) ? src : `${base}${src.slice(1)}`
}

/** `deckImageUrl` with the `app.baseURL` of the host. */
export function useDeckImageUrl(): (src: string) => string {
  const { baseURL } = useRuntimeConfig().app
  return src => deckImageUrl(src, { baseURL })
}
