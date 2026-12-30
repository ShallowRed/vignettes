import type { H3Event } from 'h3'
import type { RequestSpace } from '../utils/space'
import { isDeckPage, isEditorFrame, pageOwner, pathnameOf, routeOwner, routeSide } from '#shared/origins'
import { deckOriginOf, spacePath } from '#shared/origins/space-address'
import { decidePageAccess } from '../utils/access'
import { getActor, sessionForTicket } from '../utils/actor'
import { serverConfig } from '../utils/config'
import { requestOrigin, requestSide } from '../utils/deck-origin'
import { mintDeckTicket } from '../utils/deck-pass'
import { firstSpaceName, lastSpaceOf } from '../utils/space'
import { useAccountStore } from '../utils/users'

const READ = new Set(['GET', 'HEAD'])
// The container health checks call the server by its loopback address.
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * The path and query of a request as the browser sent them, for a redirect. h3
 * decodes `event.path`: in `Location`, a decoded `’` or line break makes the
 * answer fail, and a decoded `?` or `#` names another address.
 */
function sentPath(event: H3Event): string {
  return event.node.req.url || '/'
}

/**
 * On an instance that serves its decks apart from the studio, each origin
 * answers its own routes (`shared/origins`). The deck origin sends a page of
 * the studio to the studio, and refuses any other request of the studio; the
 * studio sends a deck page to the deck origin, with a ticket for a signed-in
 * person who may read the deck. Any other address, such as the default domain
 * of a platform, sends a read to the studio and refuses a write. Each redirect
 * is temporary: its target follows the session, or the addresses the instance
 * is set with, and a browser keeps a permanent one past a change of either.
 */
export default defineEventHandler(async (event) => {
  const side = requestSide(event)
  // The page reads it through `useOriginSide`, and the frame of the editor the origin through `useStudioOrigin`.
  event.context.originSide = side
  if (side === 'single')
    return
  event.context.studioOrigin = serverConfig().origins.studio
  if (side === 'studio' && isEditorFrame(event.path))
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (serverConfig().spaceAddresses)
    return await redirectInSpaces(event)
  const { studio, decks } = serverConfig().origins
  const { host, hostname } = new URL(requestOrigin(event))
  if (side === 'studio' && studio && host !== new URL(studio).host && !LOOPBACK.has(hostname)) {
    // A client that follows a redirect sends a write again as a read, without
    // its credentials: a script pointed at that address fails on a 404 that
    // names the cause.
    if (!READ.has(event.method))
      throw createError({ statusCode: 404, statusMessage: `Not found: this instance answers on ${studio}` })
    return sendRedirect(event, `${studio}${sentPath(event)}`, 302)
  }
  if (side === 'decks') {
    if (routeSide(event.method, event.path) !== 'studio')
      return
    if (!READ.has(event.method))
      throw createError({ statusCode: 404, statusMessage: 'Not found' })
    return sendRedirect(event, `${studio}${sentPath(event)}`, 302)
  }
  if (!READ.has(event.method) || !isDeckPage(event.path))
    return
  const ticket = await ticketFor(event)
  return sendRedirect(event, ticket
    ? `${decks}/deck-pass?${new URLSearchParams({ ticket, to: sentPath(event) })}`
    : `${decks}${sentPath(event)}`, 302)
})

/**
 * The same routing with the space addresses, each address naming its space: an
 * address without a name leads to the first space, the home page of the studio
 * to the last space of a member, and an earlier name of a space to its current
 * one. A route of a space keeps its name when it moves to the other origin. A page
 * moves to the address that names its space, and the other routes answer in
 * place, so that a tab opened before a change keeps saving.
 */
async function redirectInSpaces(event: H3Event) {
  const { studio, decks } = serverConfig().origins as { studio: string, decks: string }
  const { slug, written } = event.context.requestSpace as RequestSpace
  const { hostname } = new URL(requestOrigin(event))
  const read = READ.has(event.method)
  const path = event.path
  const sent = sentPath(event)
  const page = read ? pageOwner(path) : undefined
  // Whether the address names the space by its current name.
  const current = written !== null && written === slug
  if (requestSide(event) === 'decks') {
    if (routeSide(event.method, path) === 'studio') {
      if (!read)
        throw createError({ statusCode: 404, statusMessage: 'Not found' })
      return sendRedirect(event, `${studio}${slug && routeOwner(path) === 'space' ? spacePath(slug, sent) : sent}`, 302)
    }
    if (read && isDeckPage(path) && !current)
      return sendRedirect(event, `${deckOriginOf(slug ?? await firstSpaceName(), decks)}${sent}`, 302)
    return
  }
  if (new URL(requestOrigin(event)).host !== new URL(studio).host) {
    // A health check is led to no other host and to no space.
    if (LOOPBACK.has(hostname))
      return
    if (!read)
      throw createError({ statusCode: 404, statusMessage: `Not found: this instance answers on ${studio}` })
    return sendRedirect(event, `${studio}${written ? spacePath(written, sent) : sent}`, 302)
  }
  if (read && isDeckPage(path)) {
    const ticket = await ticketFor(event)
    const origin = deckOriginOf(slug ?? await firstSpaceName(), decks)
    return sendRedirect(event, ticket ? `${origin}/deck-pass?${new URLSearchParams({ ticket, to: sent })}` : `${origin}${sent}`, 302)
  }
  if (page === 'instance' && written)
    return sendRedirect(event, sent, 302)
  if (page === 'space' && !current) {
    const target = slug ?? await (pathnameOf(path) === '/' ? lastSpaceName(event) : firstSpaceName())
    if (target)
      return sendRedirect(event, spacePath(target, sent), 302)
  }
}

/**
 * The name of the space the home page of the studio leads to; undefined for a
 * visitor and for an account without a space, whom `src/pages/index.vue` answers.
 */
async function lastSpaceName(event: H3Event): Promise<string | undefined> {
  const { id } = await getActor(event)
  const last = id ? lastSpaceOf(event, await useAccountStore().spaces(id)) : undefined
  return last?.slug
}

/**
 * A ticket for the deck of this page, when the request is a navigation the
 * person made in the studio or from the address bar: a page of the deck origin
 * can make the browser open the studio, from the same site or through another
 * one, and must not obtain a pass that way.
 */
async function ticketFor(event: H3Event): Promise<string | null> {
  const navigation = getRequestHeader(event, 'sec-fetch-mode') === 'navigate'
    && getRequestHeader(event, 'sec-fetch-dest') === 'document'
    && ['same-origin', 'none'].includes(getRequestHeader(event, 'sec-fetch-site') ?? '')
  const session = await sessionForTicket(event)
  if (!navigation || !session)
    return null
  const page = await decidePageAccess(event, event.path)
  if (page?.decision.outcome !== 'allow')
    return null
  return await mintDeckTicket(session.identity, page.slug, session.endsAt)
}
