import type { StudioPort } from './useStudioPort'
import { readAsDataUrl } from '@vignettes/nuxt/read-as-data-url'

/** An image without a pixel, which the preview draws while the edit page reads the one of the deck. */
const WAITING = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='

/** How long an image that failed to come stays so before a new drawing asks for it again. */
const RETRY_MS = 10_000

const STUDIO_FILE_RE = /^(\/(?:media|images)\/[^#]+)(#.*)?$/

/**
 * The images of the deck in the frame of the editor. The frame has no session:
 * the edit page reads each file that the space keeps, and the frame gives it an
 * address of its own, through the resolver of `DECK_IMAGE_URL`. A slide drawn
 * before its image takes the address once the image has come.
 */
export function useFrameMedia(ask: StudioPort['ask']) {
  const addresses = shallowReactive(new Map<string, string>())
  const asked = new Map<string, number>()
  let closed = false

  async function load(path: string) {
    asked.set(path, Number.POSITIVE_INFINITY)
    try {
      const { blob } = await ask({ kind: 'file', path })
      // A browser opens no `data:` address as a page: an SVG that another person wrote runs no script there.
      const address = blob.type === 'image/svg+xml' ? await readAsDataUrl(blob) : URL.createObjectURL(blob)
      if (closed)
        URL.revokeObjectURL(address)
      else
        addresses.set(path, address)
    }
    catch {
      asked.set(path, Date.now() + RETRY_MS)
      // The browser fails to load this address without a request.
      addresses.set(path, `blob:absent${path}`)
    }
  }

  onScopeDispose(() => {
    closed = true
    for (const address of addresses.values())
      URL.revokeObjectURL(address)
  })

  /** The address of an image of the space, undefined for any other source, which keeps its own. */
  return (src: string): string | undefined => {
    const [, path, fragment = ''] = STUDIO_FILE_RE.exec(src) ?? []
    if (path === undefined)
      return undefined
    if (Date.now() >= (asked.get(path) ?? 0))
      load(path)
    const address = addresses.get(path)
    return address ? `${address}${fragment}` : WAITING
  }
}
