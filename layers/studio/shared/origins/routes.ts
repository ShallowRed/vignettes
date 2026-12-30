/**
 * Which origin a request reaches, as the server decides it: `decks` for the
 * host of the deck origin, `studio` for any other host, `single` on an instance
 * that serves everything from one origin.
 */
export type RequestSide = 'studio' | 'decks' | 'single'

/**
 * Where a route answers on an instance that serves its decks from an origin of
 * their own: `deck` for the pages of a deck, which the studio redirects to the
 * deck origin; `both` for what a deck page reads and for deck comments
 * authenticated by the view pass, on either origin; `studio` for every other
 * route, which the deck origin redirects to the studio.
 */
export type RouteSide = 'deck' | 'both' | 'studio'

const READ = ['GET', 'HEAD']

interface RouteRule {
  pattern: RegExp
  side: Exclude<RouteSide, 'studio'>
  methods: string[]
}

const SEGMENT = '[^/]+'

/** The pages of a deck: the kind of page, then the rest of its path. */
const DECK_PAGE = /^\/(slides|p|unlock|frozen)\/(.+)$/

const EDITOR_FRAME = /^\/editor-frame\/?$/

/**
 * The routes of the deck origin. A route left out answers on the studio alone:
 * a new route stays there until it is listed here.
 */
const RULES: RouteRule[] = [
  // The pages of a deck, and the route that turns a ticket into a view pass.
  { pattern: DECK_PAGE, side: 'deck', methods: READ },
  { pattern: /^\/deck-pass$/, side: 'deck', methods: READ },
  // The editor of a deck, which the edit page of the studio shows in a frame.
  { pattern: EDITOR_FRAME, side: 'deck', methods: READ },
  // The deck a page reads, and the password of a semi-private deck.
  { pattern: new RegExp(`^/api/presentations/${SEGMENT}(?:/viewer)?$`), side: 'both', methods: READ },
  { pattern: new RegExp(`^/api/p/${SEGMENT}$`), side: 'both', methods: READ },
  { pattern: new RegExp(`^/api/(?:presentations|p)/${SEGMENT}/unlock$`), side: 'both', methods: ['POST'] },
  // Deck comments, authenticated by the view pass on the deck origin.
  { pattern: new RegExp(`^/api/presentations/${SEGMENT}/comments$`), side: 'both', methods: [...READ, 'POST'] },
  { pattern: new RegExp(`^/api/presentations/${SEGMENT}/comments/${SEGMENT}$`), side: 'both', methods: ['PATCH'] },
  { pattern: new RegExp(`^/api/presentations/${SEGMENT}/comments/${SEGMENT}/replies$`), side: 'both', methods: ['POST'] },
  { pattern: new RegExp(`^/api/presentations/${SEGMENT}/comments/${SEGMENT}/replies/${SEGMENT}$`), side: 'both', methods: ['PATCH', 'DELETE'] },
  // The shared draft that the frame of the editor joins with its ticket.
  { pattern: /^\/collab$/, side: 'both', methods: READ },
  // The session a page shows, which the deck origin answers as signed out.
  { pattern: /^\/api\/_?auth\/session$/, side: 'both', methods: READ },
  // The files and the module routes a deck page loads.
  { pattern: /^\/(?:themes|images|media|backgrounds|pictograms)\/./, side: 'both', methods: READ },
  { pattern: /^\/(?:_og|_i18n|__nuxt_island)\/./, side: 'both', methods: READ },
  { pattern: /^\/api\/_nuxt_icon\/./, side: 'both', methods: READ },
  { pattern: /^\/__nuxt_error$/, side: 'both', methods: READ },
]

/** A path or an address without its query and its fragment. */
export function pathnameOf(path: string): string {
  return path.split(/[?#]/, 1)[0] ?? ''
}

/** The side of a request, from its method and its path, with or without its query. */
export function routeSide(method: string, path: string): RouteSide {
  const pathname = pathnameOf(path)
  const rule = RULES.find(rule => rule.pattern.test(pathname) && rule.methods.includes(method.toUpperCase()))
  return rule?.side ?? 'studio'
}

/**
 * The owner of a route on an instance with the space addresses: `space` for a
 * route whose answer depends on the space, which its address names; `instance`
 * for one that answers the same in every space.
 */
export type RouteOwner = 'space' | 'instance'

/** The routes of the instance; every other route is a route of a space. */
const INSTANCE_ROUTE = /^\/(?:login|account|tokens|spaces|confidentialite|recette|auth|themes|backgrounds|pictograms|_i18n|api\/(?:auth\/providers|tokens|spaces|account|themes|pictograms|templates|recette|_nuxt_icon))(?:\/|$)/

/** The pages of the studio and of the decks, which the router also opens with a slash at the end of their path. */
const PAGE = /^\/(?:edit|projects|slides|p|unlock)\/[^/]+(?:\/[^/]+)?\/?$|^\/(?:(?:trash|users|editor-frame|login|account|tokens|spaces\/new|confidentialite|recette(?:\/branche)?)\/?)?$/

/** The owner of a route, from its path. */
export function routeOwner(path: string): RouteOwner {
  return INSTANCE_ROUTE.test(pathnameOf(path)) ? 'instance' : 'space'
}

/** The owner of a page, from its path; undefined for a path that is not a page. */
export function pageOwner(path: string): RouteOwner | undefined {
  return PAGE.test(pathnameOf(path)) ? routeOwner(path) : undefined
}

/** Whether a path is the one Nuxt renders its error page at, in a request of its own that keeps the space of the address. */
export function isErrorPage(path: string): boolean {
  return pathnameOf(path) === '/__nuxt_error'
}

/** Whether a path is the one a page reads its session from. */
export function isSessionRoute(path: string): boolean {
  return /^\/api\/_?auth\/session$/.test(pathnameOf(path))
}

export interface DeckPage {
  page: 'slides' | 'p' | 'unlock' | 'frozen'
  /** The path after the kind of page, still encoded: a slug, an alias, or a bundle and its file. */
  rest: string
}

/** The deck page a path names, or `null`: `/deck-pass` is not one. */
export function deckPage(path: string): DeckPage | null {
  const match = DECK_PAGE.exec(pathnameOf(path))
  return match ? { page: match[1] as DeckPage['page'], rest: match[2]! } : null
}

/** Whether a path is a page of a deck. Another page of its origin may show it in a frame, as a deck that embeds a deck does; no page may show one of the studio (`pagePolicy`). */
export function isDeckPage(path: string): boolean {
  return deckPage(path) !== null
}

/** Whether a path is the page of the editor, which draws the deck being written: the studio alone may show it in a frame, and does not answer it itself. */
export function isEditorFrame(path: string): boolean {
  return EDITOR_FRAME.test(pathnameOf(path))
}
