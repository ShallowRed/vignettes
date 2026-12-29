import type { AccountSpace } from '#shared/access'
import type { H3Event } from 'h3'
import { FIRST_SPACE_STAYS, LAST_OWNER, SOLE_OWNER, SPACE_SUSPENDED } from '#shared/spaces'
import { FirstSpaceError, LastOwnerError, SoleOwnerError, SpacesChangedError, SuspendedSpaceError } from '../db/ports'
import { assertSignedIn } from './access'
import { accountOf } from './actor'
import { serverConfig } from './config'
import { useInstanceStores } from './db'
import { securityLog } from './security-log'
import { leaveSpace, useAccountStore } from './users'

/**
 * What a person does to a space they own or have joined, and to their account:
 * leave, close, reopen. The stores hold the rules; this module checks the role
 * in the space of the route, and gives each refusal its status and its reason.
 */

/** The answer to a change that the stores refuse; undefined for any other error. */
function refusalOf(error: unknown): { statusCode: number, statusMessage: string, data?: object } | undefined {
  if (error instanceof LastOwnerError)
    return { statusCode: 409, statusMessage: 'The space keeps an owner whose account is open', data: { reason: LAST_OWNER } }
  if (error instanceof SoleOwnerError)
    return { statusCode: 409, statusMessage: 'The account is the only owner of a space', data: { reason: SOLE_OWNER, spaces: error.spaces.map(({ id, slug, name }) => ({ id, slug, name })) } }
  if (error instanceof SuspendedSpaceError)
    return { statusCode: 403, statusMessage: 'This space is suspended', data: { reason: SPACE_SUSPENDED, spaces: error.spaces.map(({ id, slug, name }) => ({ id, slug, name })) } }
  if (error instanceof FirstSpaceError)
    return { statusCode: 403, statusMessage: 'The first space of the instance stays open', data: { reason: FIRST_SPACE_STAYS } }
  if (error instanceof SpacesChangedError)
    return { statusCode: 503, statusMessage: 'The spaces of the account are changing, try again' }
}

/** Awaits a change of the members, of a space or of an account, and answers the refusal of the stores. */
export async function answeringRefusals<T>(change: Promise<T>): Promise<T> {
  try {
    return await change
  }
  catch (error) {
    const refusal = refusalOf(error)
    throw refusal ? createError(refusal) : error
  }
}

/** 404 on an instance without the space addresses, or whose database holds one space: nothing closes there. */
export function assertSpaceAddresses(): void {
  const { spaceAddresses, database } = serverConfig()
  if (!spaceAddresses || database.driver === 'sqlite')
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
}

/** The space of a route `/api/spaces/:id/…`, as the account sees it; 404 for one it has not joined, as for an id that no space has. */
async function joinedSpace(event: H3Event, account: number): Promise<AccountSpace> {
  const id = Number(getRouterParam(event, 'id'))
  const space = (await useAccountStore().spaces(account)).find(joined => joined.id === id && !joined.invited)
  if (!space)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return space
}

/**
 * The closed space of the route, for one of its owners to download it: their
 * account may be closed with it, when it is their personal space. 409 while the
 * space is open.
 */
export async function closedSpaceOf(event: H3Event): Promise<{ space: AccountSpace, account: number, login: string }> {
  const { id: account, login, closing } = await accountOf(event)
  const space = await joinedSpace(event, account)
  if (closing && space.kind !== 'personal')
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (space.role !== 'owner')
    throw createError({ statusCode: 403, statusMessage: 'Owner role required' })
  if (space.suspended)
    throw createError({ statusCode: 403, statusMessage: 'This space is suspended', data: { reason: SPACE_SUSPENDED } })
  if (space.closingUntil === null)
    throw createError({ statusCode: 409, statusMessage: 'This space is open' })
  return { space, account, login }
}

/** Closes or reopens the space of the route, for one of its owners. */
export async function changeSpace(event: H3Event, change: 'close' | 'reopen'): Promise<void> {
  const { id: account, login } = await assertSignedIn(event)
  const { id } = await joinedSpace(event, account)
  if (!await answeringRefusals(useInstanceStores().spaces[change](id, account)))
    throw createError({ statusCode: 403, statusMessage: 'Owner role required' })
  securityLog(event, change === 'close' ? 'space-closing' : 'space-reopening', { target: id }, login)
}

/** Takes the signed-in account out of the space of the route, with its grants there. */
export async function endMembership(event: H3Event): Promise<void> {
  const { id: account, login } = await assertSignedIn(event)
  const { id } = await joinedSpace(event, account)
  await answeringRefusals(leaveSpace(id, account))
  securityLog(event, 'membership-end', { target: id }, login)
}

/** Closes the account of the request, and its personal space with it. */
export async function closeAccount(event: H3Event): Promise<void> {
  const { id, login } = await assertSignedIn(event)
  await answeringRefusals(useAccountStore().close(id))
  securityLog(event, 'account-closing', { account: id }, login)
}

/** Opens again the account of the request, which its person closed; an open one stays as it is. */
export async function reopenAccount(event: H3Event): Promise<void> {
  const { id, login, closing } = await accountOf(event)
  if (!closing)
    return
  await useAccountStore().reopen(id)
  securityLog(event, 'account-reopening', { account: id }, login)
}
