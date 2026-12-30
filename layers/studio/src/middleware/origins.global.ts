import { isDeckPage } from '#shared/origins'

/**
 * On an instance that serves its decks apart from the studio, a page renders on
 * its own origin alone. A link between a deck page and a page of the studio
 * leaves the origin: the browser loads it, and the server sends it to the other
 * origin, with a ticket when the studio gives one. On the server, this check
 * follows the one of `server/middleware/01.origins.ts` with the route the router
 * matched.
 *
 * In the browser the middleware sets the address itself: `navigateTo` with
 * `external` stops the scope of the app first, which removes its head entries,
 * the colors of Nuxt UI among them, while the next page loads.
 *
 * A deck shown in a frame leaves for a page of the studio by a load too, on an
 * instance of one origin as well: the policy of that page refuses the frame
 * (`pagePolicy`), which a change of page inside the app would not read.
 */
export default defineNuxtRouteMiddleware((to) => {
  const side = useOriginSide().value
  const deck = isDeckPage(to.path)
  const framed = import.meta.client && window.parent !== window
  if (side === 'single' ? deck || !framed : (side === 'decks') === deck)
    return
  const { pageAddress } = useSpaceAddress()
  if (import.meta.server)
    return navigateTo(pageAddress(to.fullPath), { external: true })
  window.location.assign(pageAddress(to.fullPath))
  return abortNavigation()
})
