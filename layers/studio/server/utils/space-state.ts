import type { H3Event } from 'h3'
import type { RequestSpace } from './space'
import { isErrorPage, isSessionRoute, routeOwner } from '#shared/origins'
import { closingEnd, SPACE_CLOSING, SPACE_SUSPENDED } from '#shared/spaces'
import { getActor } from './actor'
import { useAccountStore } from './users'

/** What a member still reads in a space that is not open: the error page and its header, which lead to another space. */
function answersMembers(path: string): boolean {
  return routeOwner(path) === 'instance' || isErrorPage(path) || isSessionRoute(path)
}

const isOpen = ({ suspension, closing }: RequestSpace) => suspension === null && closing === null

/**
 * Answers a person who is not a member of a suspended or closed space, and any
 * request to the deck origin, which knows no member, as a name no space has had.
 * `middleware/00.space.ts` calls it before it writes the name of the space in
 * the page, which the error page shows.
 */
export async function hideClosedSpace(event: H3Event, space: RequestSpace): Promise<void> {
  if (isOpen(space))
    return
  // The refusal of a personal token would tell that the space exists.
  const actor = await getActor(event).catch(() => undefined)
  if (!actor || actor.role === 'anonymous')
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
}

/**
 * Refuses the request of a member in a space that is not open. Its owner gets
 * the reason of a suspension, or learns that they may reopen a closed space
 * until the date that every member reads: an owner who has never opened the
 * space may not (`space-lifecycle.ts`).
 */
export async function assertSpaceOpen(event: H3Event, space: RequestSpace): Promise<void> {
  if (isOpen(space) || answersMembers(event.path))
    return
  const actor = await getActor(event)
  const owner = actor.role === 'owner'
  if (space.suspension !== null) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This space is suspended',
      data: { reason: SPACE_SUSPENDED, ...(owner && { explanation: space.suspension }) },
    })
  }
  const reopens = owner && (await useAccountStore().spaces(actor.id!)).some(({ id, invited }) => id === space.id && !invited)
  throw createError({
    statusCode: 403,
    statusMessage: 'This space is closed',
    data: { reason: SPACE_CLOSING, until: closingEnd(space.closing!).toISOString(), ...(reopens && { owner: true }) },
  })
}
