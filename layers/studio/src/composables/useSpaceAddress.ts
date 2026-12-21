import { loginHref } from '#shared/access'
import { spacePath } from '#shared/origins/space-address'

// The files of a deck that belong to its space; the other files a deck names are
// those of the instance.
const SPACE_FILE = /^\/(?:media|images)\/./

/**
 * The addresses that name the space of the page where the base of the router
 * does not: a link that leaves the router (`external`, and for Nuxt UI any
 * `target`), an address the browser loads by itself, the page a login returns
 * to, and the socket of a shared draft. The server gives the name
 * (`server/middleware/00.space.ts`), and an instance without the space
 * addresses gives none: each address is then the path.
 */
export function useSpaceAddress() {
  const space = useState<string | null>('space-name', () => (import.meta.server ? useRequestEvent()?.context.requestSpace?.name : undefined) ?? null)
  const originSide = useOriginSide()

  /** The address of a page of the space on the studio. */
  function studioAddress(path: string): string {
    return space.value ? spacePath(space.value, path) : path
  }

  /**
   * The address of a page of the space on the origin of this page: a deck
   * origin names the space in its host.
   */
  function pageAddress(path: string): string {
    return originSide.value === 'decks' ? path : studioAddress(path)
  }

  /**
   * The login page, which returns to `path` in the space. The login belongs to
   * the instance: the address it returns to names the space on either origin.
   */
  function loginAddress(path: string): string {
    return loginHref(studioAddress(path))
  }

  /** The path of the socket of a shared draft, whose upgrade reads the space in the query. */
  function collabAddress(deck: string): string {
    return `/collab?${new URLSearchParams({ deck, ...(space.value ? { space: space.value } : {}) })}`
  }

  /**
   * The address on the studio of a file a deck names in its text, which holds no
   * space: undefined for a relative path and another site (`DECK_IMAGE_URL`).
   */
  function deckFileAddress(src: string): string | undefined {
    if (!src.startsWith('/') || src.startsWith('//'))
      return undefined
    return SPACE_FILE.test(src) ? studioAddress(src) : src
  }

  return { space, pageAddress, loginAddress, collabAddress, deckFileAddress }
}
