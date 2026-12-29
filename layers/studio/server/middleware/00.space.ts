import type { H3Event } from 'h3'
import { isDeckPage, pageOwner } from '#shared/origins'
import { deckOriginOf, spacePath } from '#shared/origins/space-address'
import { getActor } from '../utils/actor'
import { serverConfig } from '../utils/config'
import { requestSide } from '../utils/deck-origin'
import { keepLastSpace, spaceOfRequest } from '../utils/space'
import { assertSpaceOpen, hideSuspendedSpace } from '../utils/space-suspension'
import { useMemberStore } from '../utils/users'

/**
 * Writes the name of the space in the addresses of the rendered page: the base
 * of its router, its links and its requests on the studio, and the origin of its
 * decks. The files of the build keep an address without a space.
 * `useRuntimeConfig(event)` is the copy of one request.
 */
function addressPage(event: H3Event, slug: string): void {
  const config = useRuntimeConfig(event)
  config.public.decksUrl = deckOriginOf(slug, serverConfig().origins.decks!)
  if (requestSide(event) !== 'studio')
    return
  const baseURL = spacePath(slug, '/')
  config.app.baseURL = baseURL
  config.app.cdnURL ||= '/'
  // The module of the link previews would read the base as the address of the site.
  Object.assign(config, { site: { ...config.site as object, url: serverConfig().origins.studio } })
  const fetchAsRequest = event.$fetch
  event.$fetch = ((request, options) => fetchAsRequest(request, { ...options, baseURL: options?.baseURL ?? baseURL })) as typeof event.$fetch
}

/** Whether the request opens a page in the space its address names, on the studio, the way to a deck included. */
function opensPage(event: H3Event): boolean {
  return event.method === 'GET' && requestSide(event) === 'studio' && pageOwner(event.path) === 'space'
}

/** Whether a person opens the page in a tab: a frame, an image or a script of another site gives another mode or destination. */
function isNavigation(event: H3Event): boolean {
  return (getRequestHeader(event, 'sec-fetch-mode') ?? 'navigate') === 'navigate'
    && (getRequestHeader(event, 'sec-fetch-dest') ?? 'document') === 'document'
}

/**
 * The space of the request, which `useStores()` reads through
 * `server/utils/space.ts`. Nitro runs the middlewares in the order of their
 * names, and this one comes first: the next ones read the database.
 */
export default defineEventHandler(async (event) => {
  const space = await spaceOfRequest(event)
  event.context.space = space.id
  // `01.origins.ts` reads it, and the page through `useSpaceAddress`.
  event.context.requestSpace = space
  await hideSuspendedSpace(event, space)
  if (!space.slug)
    return
  addressPage(event, space.slug)
  await assertSpaceOpen(event, space)
  if (!opensPage(event))
    return
  const { id, role } = await getActor(event)
  if (id === undefined || role === 'anonymous')
    return
  if (isNavigation(event))
    await useMemberStore().visit(id)
  if (!isDeckPage(event.path))
    keepLastSpace(event)
})
