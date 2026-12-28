import type { H3Event } from 'h3'
import type { RequestSpace } from './space'
import { isErrorPage, pathnameOf, routeOwner } from '#shared/origins'
import { SPACE_SUSPENDED } from '#shared/spaces'
import { getActor } from './actor'

const SESSION_ROUTE = /^\/api\/_?auth\/session$/

/** What a member still reads in a suspended space: the error page and its header, which lead to another space. */
function answersMembers(path: string): boolean {
  return routeOwner(path) === 'instance' || isErrorPage(path) || SESSION_ROUTE.test(pathnameOf(path))
}

/**
 * Answers a person who is not a member of a suspended space, and any request to
 * the deck origin, which knows no member, as a name no space has had.
 * `middleware/00.space.ts` calls it before it writes the name of the space in
 * the page, which the error page shows.
 */
export async function hideSuspendedSpace(event: H3Event, { suspension }: RequestSpace): Promise<void> {
  if (suspension === null)
    return
  // The refusal of a personal token would tell that the space exists.
  const actor = await getActor(event).catch(() => undefined)
  if (!actor || actor.role === 'anonymous')
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
}

/** Refuses the request of a member in a space that the operator suspended, and gives its owner the reason. */
export async function assertSpaceOpen(event: H3Event, { suspension }: RequestSpace): Promise<void> {
  if (suspension === null || answersMembers(event.path))
    return
  const { role } = await getActor(event)
  throw createError({
    statusCode: 403,
    statusMessage: 'This space is suspended',
    data: { reason: SPACE_SUSPENDED, ...(role === 'owner' && { explanation: suspension }) },
  })
}
