import { spaceOfRequest } from '../utils/space'

/**
 * The space of the request, which `useStores()` reads through
 * `server/utils/space.ts`. Nitro runs the middlewares in the order of their
 * names, and this one comes first: the next ones read the database.
 */
export default defineEventHandler(async (event) => {
  event.context.space = await spaceOfRequest(event)
})
