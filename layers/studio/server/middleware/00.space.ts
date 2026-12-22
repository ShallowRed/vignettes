import type { H3Event } from 'h3'
import { isDeckPage, pageOwner } from '#shared/origins'
import { deckOriginOf, spacePath } from '#shared/origins/space-address'
import { getActor } from '../utils/actor'
import { serverConfig } from '../utils/config'
import { requestSide } from '../utils/deck-origin'
import { keepLastSpace, spaceOfRequest } from '../utils/space'

/**
 * Writes the name of the space in the addresses of the rendered page: the base
 * of its router, its links and its requests on the studio, and the origin of its
 * decks. The files of the build keep an address without a space.
 * `useRuntimeConfig(event)` is the copy of one request.
 */
function addressPage(event: H3Event, name: string): void {
  const config = useRuntimeConfig(event)
  config.public.decksUrl = deckOriginOf(name, serverConfig().origins.decks!)
  if (requestSide(event) !== 'studio')
    return
  const baseURL = spacePath(name, '/')
  config.app.baseURL = baseURL
  config.app.cdnURL ||= '/'
  // The module of the link previews would read the base as the address of the site.
  Object.assign(config, { site: { ...config.site as object, url: serverConfig().origins.studio } })
  const fetchAsRequest = event.$fetch
  event.$fetch = ((request, options) => fetchAsRequest(request, { ...options, baseURL: options?.baseURL ?? baseURL })) as typeof event.$fetch
}

/** Whether the request opens a page of the studio in the space its address names. */
function opensStudioPage(event: H3Event): boolean {
  return event.method === 'GET' && requestSide(event) === 'studio' && pageOwner(event.path) === 'space' && !isDeckPage(event.path)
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
  if (!space.name)
    return
  addressPage(event, space.name)
  if (opensStudioPage(event) && (await getActor(event)).role !== 'anonymous')
    keepLastSpace(event)
})
