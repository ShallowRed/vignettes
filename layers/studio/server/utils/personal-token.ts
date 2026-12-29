import type { TokenScope, TokenSummary } from '#shared/access'
import type { H3Event } from 'h3'
import type { PersonalToken } from '../db/ports'
import type { Actor } from './actor'
import { createHash, randomBytes } from 'node:crypto'
import { scopeAllows, tokenState } from '#shared/access'
import { measureActorRead } from './actor-read'
import { clientAddress } from './client-address'
import { useInstanceStores } from './db'
import { hitRateLimit, rateLimitReached } from './rate-limit'
import { decodedPathSegments } from './request-path'

/**
 * Personal access tokens: `Authorization: Bearer vgt_…` stands for a session of
 * the token's account on the routes of {@link TOKEN_ROUTES}, with the account's
 * role capped at editor. The secret is shown once at creation; the database
 * keeps its SHA-256: a plain SHA-256 suffices, since the secret holds 256
 * random bits.
 */
const TOKEN_PREFIX = 'vgt_'

/** A secret as `mintToken` writes it: the prefix, then 32 bytes in base64url. */
const SECRET_PATTERN = new RegExp(`^${TOKEN_PREFIX}[\\w-]{43}$`)

/** The characters of the secret kept in clear, `vgt_` included, to name a token in the lists and the logs. */
const SHOWN_LENGTH = TOKEN_PREFIX.length + 8

export interface TokenRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** The route as Nitro names it, `:param` for a segment of the path and `**:param` for the rest of it, as a last segment. */
  path: string
  scope: TokenScope
}

/** The routes that accept a personal token, and the scope each one requires. */
export const TOKEN_ROUTES: TokenRoute[] = [
  { method: 'GET', path: '/api/tokens/current', scope: 'read' },
  { method: 'DELETE', path: '/api/tokens/current', scope: 'read' },
  { method: 'GET', path: '/api/projects', scope: 'read' },
  { method: 'GET', path: '/api/presentations/:slug', scope: 'read' },
  { method: 'GET', path: '/api/presentations/:slug/comments', scope: 'read' },
  { method: 'GET', path: '/api/presentations/:slug/markdown', scope: 'read' },
  { method: 'GET', path: '/api/presentations', scope: 'read' },
  { method: 'GET', path: '/api/content/decks', scope: 'read' },
  // The uploaded images, which the route serves with the access of the deck the media index keys each one to.
  { method: 'GET', path: '/media/**:path', scope: 'read' },
  { method: 'POST', path: '/api/presentations', scope: 'write' },
  { method: 'PUT', path: '/api/presentations/:slug', scope: 'write' },
  { method: 'POST', path: '/api/presentations/:slug/comments/:id/replies', scope: 'write' },
  { method: 'PATCH', path: '/api/presentations/:slug/comments/:id', scope: 'write' },
  { method: 'POST', path: '/api/presentations/:slug/publish', scope: 'write' },
  { method: 'POST', path: '/api/presentations/:slug/freeze', scope: 'write' },
  { method: 'POST', path: '/api/presentations/:slug/unfreeze', scope: 'write' },
  { method: 'POST', path: '/api/media', scope: 'write' },
  { method: 'POST', path: '/api/content/push', scope: 'write' },
  { method: 'POST', path: '/api/content/theme-rename', scope: 'write' },
  // Creates a folder with the guard of a session: an account of the owner or editor role.
  { method: 'POST', path: '/api/admin/projects', scope: 'write' },
  // Files a deck with the guard of a session, an account of the owner or editor
  // role; a token changes there `TOKEN_META_FIELDS` alone.
  { method: 'PATCH', path: '/api/admin/decks/:slug', scope: 'write' },
  // Opens the acceptance kit where it opens, for a script that checks a version
  // in a browser: the token of an owner stands for the owner's session.
  { method: 'POST', path: '/auth/recette', scope: 'write' },
]

/** The refusal of a route outside {@link TOKEN_ROUTES} to a token; the command line reads this message. */
export const ROUTE_NOT_FOR_TOKENS = 'This route does not accept a personal token'

/** The refusal of a token over its requests in the window; the command line reads this message. */
export const TOO_MANY_TOKEN_REQUESTS = 'Too many requests with this token, try again later'

/** The refusal of a client over its refused tokens in the window; the command line reads this message. */
export const TOO_MANY_INVALID_TOKENS = 'Too many invalid tokens, try again later'

const MINUTE = 60_000
const FAILURES_PER_CLIENT = 20
const FAILURE_WINDOW_MS = 10 * MINUTE
/** The most requests a token may make in its window; `TOKEN_REQUEST_LIMIT` of the command line copies it. */
export const REQUESTS_PER_TOKEN = 300
const REQUEST_WINDOW_MS = 5 * MINUTE

/** The database-backed `TokenStore` port. */
export function useTokenStore() {
  return useInstanceStores().tokens
}

export function hashToken(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}

/** A new secret, its hash and the characters shown of it. */
export function mintToken(): { secret: string, tokenHash: string, prefix: string } {
  const secret = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
  return { secret, tokenHash: hashToken(secret), prefix: secret.slice(0, SHOWN_LENGTH) }
}

export function tokenSummary(token: PersonalToken, now: Date): TokenSummary {
  return {
    id: token.id,
    name: token.name,
    prefix: token.prefix,
    scope: token.scope,
    state: tokenState(token, now),
    createdAt: token.createdAt.toISOString(),
    expiresAt: token.expiresAt.toISOString(),
    lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
    revokedAt: token.revokedAt?.toISOString() ?? null,
  }
}

function matchesSegments(expected: string[], actual: string[]): boolean {
  return expected.length === actual.length
    && expected.every((segment, i) => segment.startsWith(':') ? actual[i] !== '' : segment === actual[i])
}

/**
 * Whether `path` is one of `pattern`, whose last segment `**:<name>` takes the
 * rest of the path: segments that are not empty and that `decodedPathSegments`
 * reads as a file under the prefix, as the route does.
 */
function matchesPath(pattern: string, path: string): boolean {
  const expected = pattern.split('/')
  const actual = path.split('/')
  if (!expected.at(-1)!.startsWith('**:'))
    return matchesSegments(expected, actual)
  const rest = actual.slice(expected.length - 1)
  return matchesSegments(expected.slice(0, -1), actual.slice(0, expected.length - 1))
    && rest.length > 0 && !rest.includes('')
    && decodedPathSegments(rest.join('/')) !== null
}

/**
 * The entry of {@link TOKEN_ROUTES} this request reaches. On a routed request,
 * the route Nitro matched must be that entry's; the path alone decides before
 * the router runs.
 */
function tokenRouteOf(event: H3Event): TokenRoute | undefined {
  const path = event.path.split('?')[0]!
  const matched = (event.context?.matchedRoute as { path?: string } | undefined)?.path
  return TOKEN_ROUTES.find(route => route.method === event.method
    && matchesPath(route.path, path)
    && (matched === undefined || matched === route.path))
}

function refuse(statusCode: number, statusMessage: string): Error {
  return createError({ statusCode, statusMessage })
}

/** The answer to a token that does not authenticate, by its state. */
const REFUSALS: Record<string, string> = {
  unreadable: 'Unreadable personal token',
  unknown: 'Unknown personal token',
  revoked: 'Personal token revoked',
  expired: 'Personal token expired',
}

/** The account of a personal token and the token; `getActor` adds the role the account holds in the space. */
export type TokenAccount = Omit<Actor, 'role'> & { id: number, token: NonNullable<Actor['token']> }

/** One authentication per request: the middlewares and the guards of a route ask several times. */
const authenticated = new WeakMap<H3Event, Promise<TokenAccount | null>>()

/**
 * The account of a request that carries a personal token, null for any other
 * request, whatever the route. Refuses an unknown, revoked or expired token
 * (401), the token of a suspended or closed account (403), and a client or a
 * token over its rate limit (429).
 */
export function authenticatePersonalToken(event: H3Event): Promise<TokenAccount | null> {
  let actor = authenticated.get(event)
  if (!actor) {
    actor = authenticate(event)
    authenticated.set(event, actor)
  }
  return actor
}

/**
 * The account of a request that carries a personal token, null for any other
 * request. Adds to {@link authenticatePersonalToken} the refusal of a route
 * outside {@link TOKEN_ROUTES} or beyond the token's scope (403), checked on the
 * route the request reaches at the time of the call.
 */
export async function personalTokenActor(event: H3Event): Promise<TokenAccount | null> {
  const actor = await authenticatePersonalToken(event)
  if (!actor)
    return null
  const route = tokenRouteOf(event)
  if (!route)
    throw refuse(403, ROUTE_NOT_FOR_TOKENS)
  if (!scopeAllows(actor.token.scope, route.scope))
    throw refuse(403, `The ${actor.token.scope} scope of this token does not allow this route`)
  return actor
}

async function authenticate(event: H3Event): Promise<TokenAccount | null> {
  const header = getRequestHeader(event, 'authorization') ?? ''
  const secret = /^Bearer\s+(\S.*)$/i.exec(header)?.[1]
  if (!secret?.startsWith(TOKEN_PREFIX))
    return null

  const failures = `token-failure:${clientAddress(event)}`
  if (rateLimitReached(failures, FAILURES_PER_CLIENT))
    throw refuse(429, TOO_MANY_INVALID_TOKENS)

  const now = new Date()
  const readable = SECRET_PATTERN.test(secret)
  const token = readable ? await measureActorRead(() => useTokenStore().findByHash(hashToken(secret))) : null
  const state = token ? tokenState(token, now) : readable ? 'unknown' : 'unreadable'
  if (!token || state !== 'active') {
    console.warn(`[token] refused ${secret.slice(0, SHOWN_LENGTH)} (${state})`)
    hitRateLimit(failures, FAILURES_PER_CLIENT, FAILURE_WINDOW_MS)
    throw refuse(401, REFUSALS[state]!)
  }

  if (token.holder.suspended)
    throw refuse(403, 'The account of this token is suspended')
  if (token.holder.closed)
    throw refuse(403, 'The account of this token is closed')

  if (!hitRateLimit(`token:${token.id}`, REQUESTS_PER_TOKEN, REQUEST_WINDOW_MS))
    throw refuse(429, TOO_MANY_TOKEN_REQUESTS)

  if (!token.lastUsedAt || now.getTime() - token.lastUsedAt.getTime() >= MINUTE)
    await useTokenStore().touch(token.id, now)

  return {
    id: token.userId,
    login: token.holder.login,
    token: { id: token.id, name: token.name, prefix: token.prefix, scope: token.scope, expiresAt: token.expiresAt },
  }
}
