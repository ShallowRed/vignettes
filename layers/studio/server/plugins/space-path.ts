import type { H3Event } from 'h3'
import { splitSpacePath } from '#shared/origins/space-address'
import { serverConfig } from '../utils/config'
import { requestSide } from '../utils/deck-origin'

/** Whether the request reaches the studio; a `Host` that is not a valid host gets its 400 from the middlewares. */
function reachesStudio(event: H3Event): boolean {
  try {
    return requestSide(event) === 'studio'
  }
  catch {
    return false
  }
}

/**
 * Takes the name of the space out of an address of the studio before h3 routes
 * it, so that the routes, the pages and `shared/origins` read one path in every
 * space. h3 reads the path before its first layer and writes it again for each
 * one, so a middleware cannot change it. `utils/space.ts` reads the name.
 */
export default defineNitroPlugin((nitroApp) => {
  if (!serverConfig().spaceAddresses)
    return
  const { handler } = nitroApp.h3App
  nitroApp.h3App.handler = ((event: H3Event) => {
    const { space, path } = splitSpacePath(event.node.req.url ?? '/')
    if (space && reachesStudio(event)) {
      event.node.req.url = path
      event.context.spaceSlug = space
    }
    return handler(event)
  }) as typeof handler
})
