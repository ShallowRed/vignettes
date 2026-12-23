import type { AppSession } from '#shared/access'
import { loginHref } from '#shared/access'
import { routeOwner } from '#shared/origins/routes'
import { spacePath } from '#shared/origins/space-address'

/**
 * The addresses that name the space of the page where the base of the router
 * does not: a link that leaves the router (`external`, and for Nuxt UI any
 * `target`), an address the browser loads by itself, the page a login returns
 * to, and the socket of a shared draft. The server gives the name
 * (`server/middleware/00.space.ts`), and an instance without the space
 * addresses gives none: each address is then the path.
 */
export function useSpaceAddress() {
  const space = useState<string | null>('space-name', () => (import.meta.server ? useRequestEvent()?.context.requestSpace?.slug : undefined) ?? null)
  // A page of the instance has no space in its address: its links lead to the
  // last space of the account, which the server gives with the session.
  const linkedSpace = useState<string | null>('linked-space-name', () => space.value ?? (import.meta.server ? useRequestEvent()?.context.appSession?.space?.slug : undefined) ?? null)
  const session = useState<AppSession | null>('app-session')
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
   * The link to a page of the space. From a page of the instance, whose router
   * has no space in its base, the browser loads the page: in the last space of
   * the account, or in the space `name`. The error page of an address that names
   * no space knows none either: for a member, the browser loads the path, which
   * the server redirects to a space.
   */
  function spaceLink(path: string, name = linkedSpace.value): { to: string, external?: true } {
    if (space.value)
      return { to: path }
    if (name)
      return { to: spacePath(name, path), external: true }
    return session.value?.spaces?.length ? { to: pageAddress(path), external: true } : { to: path }
  }

  /** Opens the home page of another space: the browser loads it, since the base of the router changes. */
  function openSpace(name: string): void {
    window.location.assign(spacePath(name, '/'))
  }

  /**
   * The login page, which returns to `path` in the space. The login belongs to
   * the instance: the address it returns to names the space on either origin.
   */
  function loginAddress(path: string): string {
    return loginHref(studioAddress(path))
  }

  /**
   * The login page as a link of the header or of the home page opens it: back to
   * `path` in a space, and to the home page after a login anywhere else.
   */
  function signInAddress(path: string): string {
    return space.value ? loginAddress(path) : '/login'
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
    return routeOwner(src) === 'space' ? studioAddress(src) : src
  }

  return { space, pageAddress, spaceLink, openSpace, loginAddress, signInAddress, collabAddress, deckFileAddress }
}
