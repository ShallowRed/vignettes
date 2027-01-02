import type { AccountSpace } from '#shared/access'
import type { RenameSpace } from '#shared/spaces/creation'
import type { H3Event } from 'h3'
import type { NamedSpace } from '../db/ports'
import { FIRST_SPACE_STAYS, LAST_OWNER, SOLE_OWNER, SPACE_NAME_LIMIT, SPACE_SUSPENDED } from '#shared/spaces'
import { FirstSpaceError, LastOwnerError, SoleOwnerError, SpaceNameLimitError, SpacesChangedError, SuspendedSpaceError } from '../db/ports'
import { assertSignedIn } from './access'
import { accountOf } from './actor'
import { serverConfig } from './config'
import { useInstanceStores } from './db'
import { securityLog } from './security-log'
import { namingSpace } from './space-creation'
import { leaveSpace, useAccountStore } from './users'

/**
 * What a person does to a space they own or have joined, and to their account:
 * leave, rename, close, reopen. The stores hold the rules; this module checks the role
 * in the space of the route, and gives each refusal its status and its reason.
 */

const named = (spaces: NamedSpace[]) => spaces.map(({ id, slug, name }) => ({ id, slug, name }))

/** The refusal of a change that suspended spaces hold back. */
const suspended = (spaces: NamedSpace[]) => createError({ statusCode: 403, statusMessage: 'This space is suspended', data: { reason: SPACE_SUSPENDED, spaces: named(spaces) } })

/** Awaits a change of the members of a space, and answers 409 when it would leave the space without an open owner. */
export async function keepingOwner(change: Promise<void>): Promise<void> {
  try {
    await change
  }
  catch (error) {
    throw error instanceof LastOwnerError
      ? createError({ statusCode: 409, statusMessage: 'The space keeps an owner whose account is open', data: { reason: LAST_OWNER } })
      : error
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
 * The space of the route, open or closed, for one of its owners to download it:
 * a closed account downloads its personal space alone.
 */
export async function downloadedSpaceOf(event: H3Event): Promise<{ space: AccountSpace, account: number, login: string }> {
  const { id: account, login, closing } = await accountOf(event)
  const space = await joinedSpace(event, account)
  if (closing && space.kind !== 'personal')
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (space.role !== 'owner')
    throw createError({ statusCode: 403, statusMessage: 'Owner role required' })
  if (space.suspended)
    throw suspended([space])
  return { space, account, login }
}

/** Closes or reopens the space of the route, for one of its owners. */
export async function changeSpace(event: H3Event, change: 'close' | 'reopen'): Promise<void> {
  const { id: account, login } = await assertSignedIn(event)
  const { id } = await joinedSpace(event, account)
  const changed = await useInstanceStores().spaces[change](id, account).catch((error: unknown) => {
    if (error instanceof SuspendedSpaceError)
      throw suspended(error.spaces)
    if (error instanceof FirstSpaceError)
      throw createError({ statusCode: 403, statusMessage: 'The first space of the instance stays open', data: { reason: FIRST_SPACE_STAYS } })
    throw error
  })
  if (!changed)
    throw createError({ statusCode: 403, statusMessage: 'Owner role required' })
  securityLog(event, change === 'close' ? 'space-closing' : 'space-reopening', { target: id }, login)
}

/** Gives the space of the route another title, and another address when `slug` is not its current one, for one of its owners; 409 while the space is closed. */
export async function renameSpace(event: H3Event, { title, slug }: RenameSpace): Promise<void> {
  const { id: account, login } = await assertSignedIn(event)
  const space = await joinedSpace(event, account)
  if (space.role !== 'owner')
    throw createError({ statusCode: 403, statusMessage: 'Owner role required' })
  if (space.suspended)
    throw suspended([space])
  if (space.closingUntil !== null)
    throw createError({ statusCode: 409, statusMessage: 'This space is closed' })
  const moved = slug === space.slug ? undefined : slug
  const edit = () => useInstanceStores().spaces.edit(space.id, account, { title, slug: moved }).catch((error: unknown) => {
    throw error instanceof SpaceNameLimitError
      ? createError({ statusCode: 403, statusMessage: 'This space takes no other name', data: { reason: SPACE_NAME_LIMIT } })
      : error
  })
  if (!await (moved === undefined ? edit() : namingSpace(account, moved, edit)))
    throw createError({ statusCode: 403, statusMessage: 'Owner role required' })
  securityLog(event, 'space-rename', { target: space.id, ...(moved && { name: moved }) }, login)
}

/** Takes the signed-in account out of the space of the route, with its grants there. */
export async function endMembership(event: H3Event): Promise<void> {
  const { id: account, login } = await assertSignedIn(event)
  const { id } = await joinedSpace(event, account)
  await keepingOwner(leaveSpace(id, account))
  securityLog(event, 'membership-end', { target: id }, login)
}

/** Closes the account of the request, and its personal space with it. */
export async function closeAccount(event: H3Event): Promise<void> {
  const { id, login } = await assertSignedIn(event)
  await useAccountStore().close(id).catch((error: unknown) => {
    if (error instanceof SuspendedSpaceError)
      throw suspended(error.spaces)
    if (error instanceof SoleOwnerError)
      throw createError({ statusCode: 409, statusMessage: 'The account is the only owner of a space', data: { reason: SOLE_OWNER, spaces: named(error.spaces) } })
    if (error instanceof SpacesChangedError)
      throw createError({ statusCode: 503, statusMessage: 'The spaces of the account are changing, try again' })
    throw error
  })
  securityLog(event, 'account-closing', { account: id }, login)
}

/** Opens again the account of the request, which its person closed; an open one stays as it is. */
export async function reopenAccount(event: H3Event): Promise<void> {
  const { id, login, closing } = await accountOf(event)
  if (!closing)
    return
  if (!await useAccountStore().reopen(id))
    throw createError({ statusCode: 401, statusMessage: 'Not signed in' })
  securityLog(event, 'account-reopening', { account: id }, login)
}
