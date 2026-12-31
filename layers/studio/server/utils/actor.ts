import type { AppSession, Role, TokenScope } from '#shared/access'
import type { H3Event } from 'h3'
import type { PassIdentity } from './deck-pass'
import type { RequestSpace } from './space'
import { isPrivileged, tokenRole } from '#shared/access'
import { isErrorPage, isSessionRoute, pageOwner } from '#shared/origins'
import { closingEnd } from '#shared/spaces'
import { unsealSession } from 'h3'
import { measureActorRead } from './actor-read'
import { opensSpaces, serverConfig, sessionSettings } from './config'
import { requestSide } from './deck-origin'
import { viewPassIdentity } from './deck-pass'
import { authenticatePersonalToken, personalTokenActor } from './personal-token'
import { lastSpaceOf, spacePublishes } from './space'
import { useAccountStore, useMemberStore } from './users'

interface SessionUser {
  id?: number
  login?: string
  /** The `sessionVersion` of the account when the session opened. */
  sessionVersion?: number
}

/** The fields of a session that this module reads. */
interface SessionData {
  user?: SessionUser
  /** When a request last resealed the session, in milliseconds. */
  activeAt?: number
}

/**
 * The longest time between two reseals of a session in use. A seal expires
 * `session.seal.ttl` after it is made (nuxt.config.ts): a session that no
 * request uses for that long ends.
 */
const RESEAL_EVERY_MS = 5 * 60 * 1000

/**
 * The resolved actor: the identity of its account, and its role in the current
 * space, read from the database. An account that is not a member of the space
 * has an identity and the role `anonymous`; without an account, `id` is absent.
 */
export interface Actor {
  id?: number
  login?: string
  role: Role
  /** The personal token the request carries, when it authenticates by one. */
  token?: { id: number, name: string, prefix: string, scope: TokenScope, expiresAt: Date }
  /** Why the operator suspended the account of the session: the actor is then a visitor, without an identity. */
  suspension?: string
  /** The account of the session, when its person closed it: the actor is then a visitor, and reaches only what reopens it (`accountOf`). */
  closing?: { id: number, login: string, since: Date }
  /** Whether the database did not answer: the actor is then a visitor, whatever the session holds. */
  unread?: true
}

/** The actor as a log line names it: the login, and the token it used. */
export function actorLabel(actor: Actor | null | undefined): string {
  if (!actor?.login)
    return 'anonymous'
  return actor.token ? `${actor.login} via ${actor.token.prefix}` : actor.login
}

const ANONYMOUS: Actor = { role: 'anonymous' }

/**
 * The account whose grants on the decks and the folders of the space this
 * actor uses: none for an account that is not a member, even when a grant
 * still names it.
 */
export function grantee(actor: Actor): number | undefined {
  return actor.role === 'anonymous' ? undefined : actor.id
}

/**
 * The role of an account in the current space, read from its membership:
 * `anonymous` for an account that is not a member.
 */
export async function roleInSpace(id: number): Promise<Role> {
  return await useMemberStore().roleOf(id) ?? 'anonymous'
}

/**
 * The actor of a request that carries a personal token, null for any other
 * request: the account of the token, with its role in the space capped by
 * `tokenRole`.
 */
async function tokenActor(event: H3Event): Promise<Actor | null> {
  const account = await personalTokenActor(event)
  if (!account)
    return null
  return { ...account, role: tokenRole(await measureActorRead(() => roleInSpace(account.id))) }
}

/**
 * The actor of a session identity, its role read from the database. `null` for
 * a stale session: its account is removed, or its id names another login, or
 * the account ended its sessions after this one opened (logout, role change).
 * A visitor (`unread`) while the database does not answer, so that a lowered role cannot
 * come back from the env login map or the session; the cookie stays. The session
 * of a suspended account stays too, for the login page to give the reason, and
 * the one of a closed account, for its person to reopen it.
 */
async function resolveActor(user: SessionUser | undefined): Promise<Actor | null> {
  if (!user?.id)
    return ANONYMOUS
  const id = user.id
  let account, role
  try {
    [account, role] = await measureActorRead(() => Promise.all([useAccountStore().getAccount(id), roleInSpace(id)]))
  }
  catch {
    return { ...ANONYMOUS, unread: true }
  }
  if (!account || account.login !== user.login || account.sessionVersion !== (user.sessionVersion ?? 0))
    return null
  if (account.suspension !== null)
    return { ...ANONYMOUS, suspension: account.suspension }
  if (account.closing !== null)
    return { ...ANONYMOUS, closing: { id, login: account.login, since: account.closing } }
  return { id, login: account.login, role }
}

/** The actor of a request read from its session cookie, which it clears when the session is stale or ended. */
async function readActor(event: H3Event): Promise<Actor> {
  if (!getCookie(event, sessionSettings().name))
    return ANONYMOUS
  const session = await getUserSession(event).catch(() => null) as SessionData | null
  const actor = await resolveActor(session?.user)
  if (actor)
    return actor
  await clearUserSession(event)
  return ANONYMOUS
}

/**
 * The actor for an H3 request: the account of its personal token, else of its
 * session; anonymous without either, with a stale or ended session, and on the
 * deck origin, which holds no session of the studio. `getActor` keeps it in
 * `event.context.actor` for the rest of the request, so that the middlewares
 * and the route read the account once.
 */
export async function getActor(event: H3Event): Promise<Actor> {
  if (event.context?.actor)
    return event.context.actor as Actor
  const actor = requestSide(event) === 'decks'
    ? ANONYMOUS
    : await tokenActor(event) ?? await readActor(event)
  if (event.context)
    event.context.actor = actor
  return actor
}

/** The account of a request, open or closed by its person, for the routes that show, reopen or download what is theirs; 401 without one. */
export async function accountOf(event: H3Event): Promise<{ id: number, login: string, closing: Date | null }> {
  const { id, login, closing } = await getActor(event)
  if (closing)
    return { id: closing.id, login: closing.login, closing: closing.since }
  if (id === undefined || !login)
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  return { id, login, closing: null }
}

/** Makes the next `getActor` read the role of the account again, after a long wait. A personal token keeps the role read at the start of the request (docs/decisions/0036-the-server-reads-the-decks-in-a-thread.md). */
export function forgetActor(event: H3Event): void {
  if (event.context?.actor && !(event.context.actor as Actor).token)
    event.context.actor = undefined
}

/**
 * The actor of a request on one deck. On the deck origin, it is the account of
 * the view pass of that deck, read again from the database, so that a logout or
 * a role change ends the pass; elsewhere, `getActor`. It stays out of
 * `event.context.actor`, which names the actor of the request on every deck.
 */
export async function getDeckActor(event: H3Event, slug: string): Promise<Actor> {
  if (requestSide(event) !== 'decks')
    return await getActor(event)
  const identity = await viewPassIdentity(event, slug)
  return identity ? await actorOfPass(identity) : ANONYMOUS
}

/** The actor of the account that a pass or a ticket names, read again from the database as for a session. */
export async function actorOfPass(identity: PassIdentity): Promise<Actor> {
  return await resolveActor(identity) ?? ANONYMOUS
}

/**
 * What a ticket holds of the session of this request: its account, its version,
 * and when it ends, in milliseconds. `null` without a session. The version is
 * the one the session holds: a ticket ends with the session that asked for it.
 */
export async function sessionForTicket(event: H3Event): Promise<{ identity: PassIdentity, endsAt: number } | null> {
  const { id, login } = await getActor(event)
  const endsAt = id && login ? await sessionEndsAt(event) : null
  if (!id || !login || !endsAt)
    return null
  const { user } = await getUserSession(event) as SessionData
  return { identity: { id, login, sessionVersion: user?.sessionVersion ?? 0 }, endsAt }
}

/**
 * Reseals the session of a signed-in actor at most every `RESEAL_EVERY_MS`, so
 * that its seal expires one idle lifetime after its last request. The
 * `session-activity` middleware calls it on each `GET` request.
 */
export async function keepSessionActive(event: H3Event): Promise<void> {
  if (requestSide(event) === 'decks')
    return
  // A request made with a personal token leaves the session as it is, and its
  // route is checked once the router has matched it.
  if (await authenticatePersonalToken(event))
    return
  if (!(await getActor(event)).id)
    return
  const session = await getUserSession(event) as SessionData
  const now = Date.now()
  if (now - (session.activeAt ?? 0) >= RESEAL_EVERY_MS)
    await setUserSession(event, { activeAt: now })
}

/** The user a login seals in its session. */
interface LoginUser {
  id: number
  login: string
  name?: string | null
  avatar?: string | null
  role: Role
}

/**
 * Opens the session of a login, which carries the current version of the
 * account. `replaceUserSession` replaces the data of the session; h3 keeps the
 * id and the `createdAt` of a session the request already carries.
 */
export async function openUserSession(event: H3Event, user: LoginUser): Promise<void> {
  const sessionVersion = (await useAccountStore().getAccount(user.id))?.sessionVersion ?? 0
  await replaceUserSession(event, { user: { ...user, sessionVersion }, activeAt: Date.now() })
  delete event.context?.actor
}

/**
 * When the session of this request ends whatever its use, in milliseconds:
 * `maxAge` after the `createdAt` that h3 seals with the session and from which
 * it expires it. `null` for a request without a session cookie.
 */
export async function sessionEndsAt(event: H3Event): Promise<number | null> {
  const { name, password, maxAge, seal } = sessionSettings()
  if (!maxAge || !password || !getCookie(event, name))
    return null
  const { createdAt } = await getSession(event, { name, password, maxAge, seal })
  return createdAt ? createdAt + maxAge * 1000 : null
}

/**
 * The UI-facing session for an H3 request: identity (from the sealed session) +
 * runtime role (database-first). The single source for both `/api/auth/session`
 * and the SSR seed, so the header renders the same branch on server and client.
 * With the space addresses, it names the spaces of the account and the one the
 * header shows: a page of the instance, and the error page of an address that
 * names no space, show the last space, with its role there. A person who is
 * not a member of a space that does not publish gets the name of its address in
 * place of its title.
 */
export async function getAppSession(event: H3Event): Promise<AppSession> {
  const actor = await getActor(event)
  const session = actor.id ? await getUserSession(event).catch(() => null) : null
  const { spaceAddresses, backupRetentionDays } = serverConfig()
  const identity = { user: session?.user || null, loggedIn: !!session?.user, ...(opensSpaces() && { opensSpaces: true }), ...(backupRetentionDays && { backupRetentionDays }), ...(actor.suspension !== undefined && { suspension: actor.suspension }), ...(actor.closing && { closingUntil: closingEnd(actor.closing.since).toISOString() }) }
  const inSpace = async () => ({ ...identity, role: actor.role, ...(isPrivileged(actor.role) && { publishes: await spacePublishes() }) })
  if (!spaceAddresses)
    return await inSpace()
  const spaces = identity.loggedIn ? await useAccountStore().spaces(actor.id!) : []
  const { id, slug, name, kind } = event.context.requestSpace as RequestSpace
  if (slug !== null) {
    const member = actor.role !== 'anonymous'
    const title = member || await spacePublishes() ? name! : slug
    return { ...await inSpace(), space: { id, slug, name: title, ...(member && { kind: kind! }) }, spaces }
  }
  if (pageOwner(event.path) !== 'instance' && !isErrorPage(event.path) && !isSessionRoute(event.path))
    return { ...identity, role: actor.role, spaces }
  const last = lastSpaceOf(event, spaces)
  return { ...identity, role: last?.role ?? 'anonymous', space: last && { id: last.id, slug: last.slug, name: last.name, kind: last.kind }, spaces }
}

function readCookie(header: string | null, name: string): string | undefined {
  const entry = header?.split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`))
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : undefined
}

/** All this reader needs of a request: the cookie header. */
interface RequestWithCookies {
  headers: { get: (name: string) => string | null }
}

/**
 * `getActor` for a request that carries no H3Event, which is every WebSocket
 * upgrade: unseal the nuxt-auth-utils session cookie directly, with the same
 * lifetimes. A stale or ended session is anonymous; the next HTTP request
 * clears it.
 */
export async function getActorFromRequest(request: RequestWithCookies): Promise<Actor> {
  const { name, password, maxAge, seal } = sessionSettings()
  const sealed = readCookie(request.headers.get('cookie'), name)
  if (!sealed || !password)
    return { role: 'anonymous' }

  const session = await unsealSession(undefined as never, { password, maxAge, seal }, sealed)
    .catch(() => null)
  return await resolveActor((session?.data as SessionData | undefined)?.user) ?? ANONYMOUS
}
