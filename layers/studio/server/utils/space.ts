import type { AccountSpace } from '#shared/access'
import type { SpaceKind } from '#shared/spaces'
import type { H3Event } from 'h3'
import type { Space } from '../db/ports'
import { AsyncLocalStorage } from 'node:async_hooks'
import { isSpaceName } from '#shared/origins/space-address'
import { FIRST_SPACE } from '#shared/spaces'
import { serverConfig } from './config'
import { databaseReady, servedSpace, useInstanceStores } from './db'
import { deckSpaceName } from './deck-origin'

/**
 * The current space: the space of the request, of the script or of the task
 * that reaches the stores. A request carries it in `event.context.space`, which
 * `middleware/00.space.ts` sets before every other middleware, and Nitro hands
 * the event of the request to `useEvent()` (`nitro.experimental.asyncContext`).
 * Outside a request, the work runs in `withSpace(spaceId, work)`: the boot
 * plugins, each hook of the collab server, with the space of its connection
 * context, and the archive of a space, read while it is sent. A copy to another
 * space writes there in the same way.
 */

const opened = new AsyncLocalStorage<number>()

/** Runs `work` in a space, outside a request or in the place of the space of the request. */
export function withSpace<T>(spaceId: number, work: () => T): T {
  return opened.run(spaceId, work)
}

function currentEvent(): H3Event | undefined {
  // `useEvent()` throws outside a request, and Vitest, which runs the server
  // modules without Nitro, has no such function.
  try {
    return useEvent()
  }
  catch {
    return undefined
  }
}

/**
 * What a log line adds to name the space of a request: nothing for the first one
 * and for a request that got none. The hook of the API errors runs once the
 * context of the request has ended, so this reads the event.
 */
export function spaceTag(event: H3Event): string {
  const space = event.context?.space as number | undefined
  return space === undefined || space === FIRST_SPACE ? '' : ` in space ${space}`
}

/** The id of the current space; throws outside a space. */
export function currentSpace(): number {
  const space = opened.getStore() ?? currentEvent()?.context.space
  if (space === undefined)
    throw new Error('The stores of a space are reached outside a space: a request gets one from middleware/00.space.ts, any other work runs in withSpace() of server/utils/space.ts.')
  return space
}

/**
 * Whether the current space is the first one, which keeps what the instance has
 * once, under names without a space: the frozen bundles, the files of
 * `/images`, the content token, the acceptance kit and the published themes.
 */
export function inFirstSpace(): boolean {
  return currentSpace() === FIRST_SPACE
}

/** 404 outside the first space, for a route of what the instance has once. */
export function assertFirstSpace(): void {
  if (!inFirstSpace())
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
}

/** Whether the current space publishes (`Space.publishes`), read once per request. */
export async function spacePublishes(): Promise<boolean> {
  const read = () => useInstanceStores().spaces.publishes(currentSpace())
  const context = opened.getStore() === undefined ? currentEvent()?.context : undefined
  return await (context ? context.spacePublishes ??= read() : read())
}

/** The space that has, or has had, this name. */
async function spaceNamed(name: string): Promise<Space | null> {
  return isSpaceName(name) ? await useInstanceStores().spaces.bySlug(name) : null
}

/** The space a request reaches and, when its address names it, its row (`Space`) and the name the address writes. */
export interface RequestSpace {
  id: number
  slug: string | null
  name: string | null
  kind: SpaceKind | null
  written: string | null
  /** Why the space is suspended (`Space.suspension`). */
  suspension: string | null
  /** When it was closed (`Space.closing`). */
  closing: Date | null
}

/**
 * The space the address of a request names: the first segment on the studio,
 * which `plugins/space-path.ts` takes out of the path, or the subdomain of the
 * deck origin. An address without a name reaches the first space, and a name
 * that no space has had is a 404.
 */
export async function spaceOfRequest(event: H3Event): Promise<RequestSpace> {
  await databaseReady()
  const name = deckSpaceName(event) ?? event.context.spaceSlug as string | undefined
  if (name === undefined)
    return { id: servedSpace(), slug: null, name: null, kind: null, written: null, suspension: null, closing: null }
  const space = await spaceNamed(name)
  if (!space)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return { ...space, written: name }
}

/** The current name of the first space, where an address without a name leads. */
export async function firstSpaceName(): Promise<string> {
  const spaces = await useInstanceStores().spaces.list()
  return spaces.find(space => space.id === FIRST_SPACE)!.slug
}

const LAST_SPACE_COOKIE = 'last_space'
const LAST_SPACE_MAX_AGE = 365 * 24 * 60 * 60

/** Keeps the current space as the last one a member opened in this browser. */
export function keepLastSpace(event: H3Event): void {
  setCookie(event, LAST_SPACE_COOKIE, String(currentSpace()), {
    httpOnly: true,
    secure: serverConfig().secureCookies,
    sameSite: 'lax',
    path: '/',
    maxAge: LAST_SPACE_MAX_AGE,
  })
}

/**
 * The last space an account opened in this browser, among the spaces it is a
 * member of (`AccountStore.spaces`, by id): the first of them without a cookie,
 * or when the cookie names another space. An account whose spaces are all
 * suspended or closed gets one of them, whose error page tells its owner more. A
 * space that invites the account waits for it to open that space itself.
 */
export function lastSpaceOf(event: H3Event, spaces: AccountSpace[]): AccountSpace | undefined {
  const last = getCookie(event, LAST_SPACE_COOKIE)
  const joined = spaces.filter(space => !space.invited)
  const open = joined.filter(space => !space.suspended && space.closingUntil === null)
  const among = open.length > 0 ? open : joined
  return among.find(space => String(space.id) === last) ?? among[0]
}

/**
 * The space of a collab socket, whose upgrade skips the plugins and the
 * middlewares of a request: its query names it (`?space=`). Without a name, the
 * first space; a name that no space has had, or a suspended or closed space, refuses the upgrade.
 */
export async function spaceOfUpgrade(request: Pick<Request, 'url'>): Promise<number> {
  await databaseReady()
  const name = serverConfig().spaceAddresses ? new URL(request.url).searchParams.get('space') : null
  if (name === null)
    return servedSpace()
  const space = await spaceNamed(name)
  if (!space || space.suspension !== null || space.closing !== null)
    throw new Response('Not found', { status: 404 })
  return space.id
}
