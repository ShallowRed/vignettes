import type { AccessDecision, DeckGrant, GrantTerm, Lifecycle, PublicationStatus } from '#shared/access'
import type { H3Event } from 'h3'
import type { DeckMetaRecord } from '../db/ports'
import type { Actor } from './actor'
import { canComment, canDeleteCommentMessage, canEditCommentMessage, canReadComments, canResolveComment, canShare, decideAccess, isPrivileged, mayEdit, servedAccess, sharingLimit } from '#shared/access'
import { isFolderPath } from '#shared/projects'
import { isDeckSlug, parentOf, resolveDeckStatus, splitFrontmatter } from '@vignettes/core/deck'
import { accessCookieName, mintAccessPass, verifyAccessPass } from './access-pass'
import { getActor, getDeckActor, grantee } from './actor'
import { clientAddress } from './client-address'
import { serverConfig } from './config'
import { contentTokenActor } from './content-token'
import { hashAccessPassword, needsRehash, verifyAccessPassword } from './password'
import { hitRateLimit } from './rate-limit'
import { securityLog } from './security-log'
import { deckOfPagePath, folderGrantScope, publishedSource, useDeckMeta, useGrants, useMediaIndex, usePermissionStore, useProjectPermissionStore } from './sources'
import { currentSpace, spacePublishes } from './space'

// Semi-private decks are guarded by a shared password, so throttle guesses per
// client and deck to keep the scrypt check from becoming a brute-force oracle.
const PASSWORD_ATTEMPTS = 10
const PASSWORD_WINDOW_MS = 5 * 60 * 1000

/**
 * Server-side access gate: the I/O adapter around the pure `decideAccess`. Resolves
 * the actor's role, their per-deck grant and the semi-private password grant, then
 * maps the decision to HTTP. All deck routes call this so per-status gating is
 * defined once.
 */
export interface GateOptions {
  slug: string
  status: PublicationStatus
  lifecycle?: Lifecycle
  /** The deck's access-password hash (db column or frontmatter), if any. */
  storedHash?: string
  /**
   * The password the visitor posted to an unlock route (`unlockDeck`). Every
   * other route lets the visitor in on the cookie the unlock route gave them.
   */
  password?: string
}

/**
 * The view-gate inputs of a deck, resolved in one place for every route that
 * gates on it. A managed row is the truth. A published deck whose row predates
 * that flag follows its frontmatter. A draft that was never published follows
 * its row, whose status defaults to private. A slug with no row and no published
 * version answers null, and its callers treat it as absent.
 */
export async function gateOptionsOf(slug: string, hints: { lifecycle?: Lifecycle, folderStatus?: string } = {}): Promise<GateOptions | null> {
  const meta = await useDeckMeta().get(slug)
  const stub = meta?.managed ? null : (await publishedSource.load(slug))?.raw
  if (meta && !stub)
    return { slug, status: meta.status, lifecycle: hints.lifecycle ?? meta.lifecycle, storedHash: meta.accessPasswordHash }
  if (!stub)
    return null
  const access = servedAccess({
    status: resolveDeckStatus(stub, hints.folderStatus),
    accessPasswordHash: splitFrontmatter(stub).data.accessPassword as string | undefined,
  }, await spacePublishes())
  return { slug, status: access.status, lifecycle: hints.lifecycle ?? meta?.lifecycle, storedHash: access.accessPasswordHash }
}

/**
 * The actor's effective grant on this deck — its per-deck grant folded with any
 * grant on the deck's project (a project grant opens every deck in the project).
 * A permission-store failure never grants anything.
 */
export async function resolveGrant(actor: Actor, slug: string): Promise<DeckGrant | undefined> {
  const account = grantee(actor)
  if (!account)
    return undefined
  return await useGrants().get(slug, account).catch(() => undefined) ?? undefined
}

/**
 * The deck that the path of a page names, by its slug or an alias, and the
 * access decision for this request on it; null when no deck has that name.
 */
export async function decidePageAccess(event: H3Event, path: string): Promise<{ slug: string, decision: AccessDecision } | null> {
  const slug = await deckOfPagePath(path)
  const gate = slug ? await gateOptionsOf(slug) : null
  return slug && gate ? { slug, decision: await decideDeckAccess(event, gate) } : null
}

/** The access decision for this request on this deck, before its mapping to HTTP. */
export async function decideDeckAccess(event: H3Event, opts: GateOptions): Promise<AccessDecision> {
  const { slug, status, lifecycle, storedHash } = opts
  const actor = await getDeckActor(event, slug)
  const grant = await resolveGrant(actor, slug)
  const hasPassword = Boolean(storedHash)
  const passwordGranted = hasPassword
    ? await resolvePasswordGrant(event, actor, slug, storedHash!, opts.password)
    : false

  return decideAccess({ status, lifecycle, role: actor.role, grant, hasPassword, passwordGranted, asksToSignIn: asksToSignIn(actor) })
}

/**
 * The unlock routes: the password of a semi-private deck, posted in the body of
 * the request so that no URL carries it. A right password sets the cookie of
 * the deck; a wrong one answers as the gate does.
 */
export async function unlockDeck(event: H3Event, gate: GateOptions): Promise<{ unlocked: true }> {
  const body = await readBody<{ password?: unknown }>(event).catch(() => null)
  if (typeof body?.password !== 'string' || !body.password)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { password }' })
  await gateDeckAccess(event, { ...gate, password: body.password })
  return { unlocked: true }
}

/** Whether a freeze is generating its bundle and reads the deck it freezes: no visitor makes that request. */
export function isFreezeRead(prerendering: boolean | undefined, bundle: { onlySlug?: string }, slug: string): boolean {
  return prerendering === true && bundle.onlySlug === slug
}

/** Throws `createError` on deny/needs-password; returns normally on allow. */
export async function gateDeckAccess(event: H3Event, opts: GateOptions): Promise<void> {
  const decision = await decideDeckAccess(event, opts)

  switch (decision.outcome) {
    case 'allow':
      return
    case 'needs-password':
      throw createError({
        statusCode: 401,
        statusMessage: 'Password required',
        data: { requiresPassword: true },
      })
    case 'deny':
      // A signed-in actor who may not view this deck reads 404, the answer of a
      // slug that does not exist, so trying slugs teaches them nothing. An
      // anonymous visitor reads 401, which does confirm that the deck exists:
      // the person a private deck was shared with has to be told to sign in.
      throw createError({
        statusCode: decision.reason === 'forbidden' ? 404 : 401,
        statusMessage: decision.reason === 'forbidden' ? 'Not found' : 'Authentication required',
      })
  }
}

/**
 * An uploaded image is allowed to a request that may view one of the live decks
 * referencing it. `public` tells whether all of them are public.
 */
export async function decideMediaAccess(event: H3Event, mediaName: string): Promise<{ allowed: boolean, public: boolean }> {
  const decks = (await Promise.all((await useMediaIndex().decksFor(mediaName)).map(slug => gateOptionsOf(slug))))
    .filter(deck => deck !== null)

  let allowed = false
  for (const deck of decks) {
    const decision = await decideDeckAccess(event, deck)
    if (decision.outcome === 'allow') {
      allowed = true
      break
    }
  }
  return { allowed, public: decks.length > 0 && decks.every(deck => deck.status === 'public') }
}

/**
 * Whether this actor may edit this deck: the shared `mayEdit` rule on their
 * effective grant and the deck's lifecycle. Used by the HTTP guard below and by
 * the collab upgrade, which answers with a WebSocket response.
 */
export async function canActorEditDeck(actor: Actor, slug: string): Promise<boolean> {
  const [grant, meta] = await Promise.all([resolveGrant(actor, slug), useDeckMeta().get(slug)])
  return mayEdit(actor.role, grant, meta?.lifecycle)
}

/**
 * Refuses unless the actor may edit this deck (privileged role or editor grant).
 * `contentToken` lets the route accept the content token in place of a session:
 * only the markdown write path opts in (see `content-token.ts`).
 */
export async function assertCanEditDeck(event: H3Event, slug: string, opts: { contentToken?: boolean } = {}): Promise<Actor> {
  return await assertActorCanEdit(event, (opts.contentToken ? contentTokenActor(event) : null) ?? await getActor(event), slug)
}

/**
 * Refuses unless the actor of this deck may read its working draft, which whoever
 * may edit it reads: on the deck origin, the account of its view pass. The write
 * routes keep `assertCanEditDeck`, which reads the session alone.
 */
export async function assertCanReadDraft(event: H3Event, slug: string): Promise<Actor> {
  return await assertActorCanEdit(event, contentTokenActor(event) ?? await getDeckActor(event, slug), slug)
}

async function assertActorCanEdit(event: H3Event, actor: Actor, slug: string): Promise<Actor> {
  if (!await canActorEditDeck(actor, slug))
    throw await refusalOnDeck(event, actor, slug)
  await assertNotTrashed(slug)
  return actor
}

/**
 * Refuses unless the actor may manage the grants of this deck (`canShare`), with
 * the answers of `assertCanEditDeck`. A slug with no deck answers 404.
 */
export async function assertCanShareDeck(event: H3Event, slug: string): Promise<Actor> {
  const actor = await getActor(event)
  if (!canShare(actor.role, await resolveGrant(actor, slug)))
    throw await refusalOnDeck(event, actor, slug)
  await assertNotTrashed(slug)
  await assertDeckExists(slug)
  return actor
}

/** 404 for a slug with no deck: `POST /api/presentations` creates one. */
export async function assertDeckExists(slug: string): Promise<void> {
  if (await gateOptionsOf(slug) === null)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
}

/**
 * The date until which this actor may give access to this deck (`sharingLimit`),
 * from the editor grants they hold on the deck and on the folder whose grants
 * open it (`folderGrantScope`).
 */
export async function sharingLimitOn(actor: Actor, slug: string): Promise<Date | null> {
  const account = grantee(actor)
  if (isPrivileged(actor.role) || !account)
    return sharingLimit(actor.role, [])
  const folder = await folderGrantScope(await useDeckMeta().projectOf(slug))
  const [onDeck, onFolder] = await Promise.all([
    usePermissionStore().listForDeck(slug),
    folder ? useProjectPermissionStore().listForProject(folder) : Promise.resolve([]),
  ])
  const own = <T extends GrantTerm & { userId: number }>(grants: T[]) => grants.find(grant => grant.userId === account)
  return sharingLimit(actor.role, [own(onDeck), own(onFolder)])
}

/**
 * The refusal of a write on a deck. An actor who may not even view it is
 * answered as if the deck were absent, the way the view gate does; one who may
 * view it reads 403, which tells them nothing they could not already see.
 */
async function refusalOnDeck(event: H3Event, actor: Actor, slug: string): Promise<Error> {
  if (asksToSignIn(actor))
    return createError({ statusCode: 401, statusMessage: 'Authentication required' })
  const gate = await gateOptionsOf(slug)
  const viewable = gate !== null && (await decideDeckAccess(event, gate)).outcome === 'allow'
  return viewable
    ? createError({ statusCode: 403, statusMessage: 'Forbidden' })
    : createError({ statusCode: 404, statusMessage: 'Not found' })
}

/**
 * A trashed deck accepts no write: it stays absent (draft, publish, collab,
 * sharing all refused) until restored from the corbeille.
 */
async function assertNotTrashed(slug: string): Promise<void> {
  if (await useDeckMeta().isTrashed(slug))
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
}

/**
 * 403/401 unless the actor may create a deck in `project`: a privileged role
 * anywhere, or an `editor` grant on the folder whose grants open its decks
 * (`folderGrantScope`; the master key already lets them edit every deck in it).
 */
export async function assertCanCreateInProject(event: H3Event, project?: string): Promise<Actor> {
  const actor = await getActor(event)
  const account = grantee(actor)
  const folder = account ? await folderGrantScope(project).catch(() => null) : null
  const folderGrant = folder && account
    ? await useProjectPermissionStore().get(folder, account).catch(() => undefined) ?? undefined
    : undefined
  if (!mayEdit(actor.role, folderGrant)) {
    throw createError({
      statusCode: roleRefusal(actor),
      statusMessage: 'Owner or editor role required, or an editor grant on the target folder',
    })
  }
  return actor
}

/**
 * The folder the `:slug` of a folder grant route names, decoded: 400 for a
 * subfolder, whose decks take the grants of its top-level folder.
 */
export function folderGrantSlug(event: H3Event): string {
  const slug = getRouterParam(event, 'slug', { decode: true })
  if (slug && isFolderPath(slug) && parentOf(slug) !== null)
    throw createError({ statusCode: 400, statusMessage: 'Grants are set on a top-level folder' })
  if (!slug || !isDeckSlug(slug))
    throw createError({ statusCode: 400, statusMessage: 'Invalid folder slug' })
  return slug
}

/** Resolved actor, grant and live deck metadata for a comment route. */
export interface CommentContext {
  actor: Actor & { id: number, login: string }
  grant: DeckGrant | undefined
  meta: DeckMetaRecord
}

/**
 * Resolves the actor, grant and published deck row for a comment route without
 * acting as an existence oracle: anonymous callers read 401, signed-in callers
 * outside the deck circle read 404, and absent, trashed or unpublished decks
 * read 404.
 */
export async function resolveCommentContext(event: H3Event, slug: string): Promise<CommentContext> {
  const actor = await getDeckActor(event, slug)
  if (asksToSignIn(actor) || actor.id === undefined || !actor.login)
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  const grant = await resolveGrant(actor, slug)
  if (!canReadComments(actor.role, grant))
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const meta = await useDeckMeta().get(slug)
  if (!meta || !meta.published)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return { actor: { ...actor, id: actor.id, login: actor.login }, grant, meta }
}

/** Refuses unless the caller is in the deck circle of a published deck. */
export async function assertCanReadComments(event: H3Event, slug: string): Promise<CommentContext> {
  return await resolveCommentContext(event, slug)
}

/** Refuses unless the caller may post or mutate comments on a live published deck. */
export async function assertCanComment(event: H3Event, slug: string): Promise<CommentContext> {
  const ctx = await resolveCommentContext(event, slug)
  if (!canComment(ctx.actor.role, ctx.grant, ctx.meta.lifecycle))
    throw createError({ statusCode: 403, statusMessage: 'Comments are closed on a frozen or archived deck' })
  return ctx
}

/** Refuses unless the caller may resolve or reopen the thread. */
export function assertCanResolveComment(ctx: CommentContext, threadAuthorId: number | null): void {
  if (!canResolveComment(ctx.actor, threadAuthorId, ctx.grant, ctx.meta.lifecycle))
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
}

/** Refuses unless the caller may edit the comment message. */
export function assertCanEditCommentMessage(ctx: CommentContext, messageAuthorId: number | null): void {
  if (!canEditCommentMessage(ctx.actor, messageAuthorId, ctx.grant, ctx.meta.lifecycle))
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
}

/** Refuses unless the caller may delete the comment message. */
export function assertCanDeleteCommentMessage(ctx: CommentContext, messageAuthorId: number | null): void {
  if (!canDeleteCommentMessage(ctx.actor, messageAuthorId, ctx.grant, ctx.meta.lifecycle))
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
}

/**
 * Whether a refusal asks the actor to sign in: a visitor, and an account
 * without a role in the space on an instance without the space addresses. With
 * them, such an account is refused as a signed-in actor is, by 404 where a
 * visitor reads 401: it may hold a role in another space.
 */
function asksToSignIn(actor: Actor): boolean {
  return actor.role === 'anonymous' && (actor.id === undefined || !serverConfig().spaceAddresses)
}

/** The status of a refusal for want of a role: 401 to sign in, 404 to an account without one, 403 to a member. */
export function roleRefusal(actor: Actor): number {
  return asksToSignIn(actor) ? 401 : actor.role === 'anonymous' ? 404 : 403
}

/** 401 unless a signed-in account makes the request. */
export async function assertSignedIn(event: H3Event): Promise<Actor & { id: number, login: string }> {
  const actor = await getActor(event)
  if (actor.id === undefined || !actor.login)
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  return { ...actor, id: actor.id, login: actor.login }
}

/** 403/401 unless the actor's global role is `owner` or `editor` (catalog administration). */
export async function assertPrivileged(event: H3Event): Promise<Actor> {
  const actor = await getActor(event)
  if (!isPrivileged(actor.role)) {
    throw createError({
      statusCode: roleRefusal(actor),
      statusMessage: 'Owner or editor role required',
    })
  }
  return actor
}

/** The actor of a content script (`/api/content/*`): the content token, or a privileged session. */
export async function assertContentScript(event: H3Event): Promise<Actor> {
  return contentTokenActor(event) ?? await assertPrivileged(event)
}

/** 403/401 unless the actor's global role is `owner` (user and grant management). */
export async function assertOwner(event: H3Event): Promise<Actor> {
  const actor = await getActor(event)
  if (actor.role !== 'owner') {
    throw createError({
      statusCode: roleRefusal(actor),
      statusMessage: 'Owner role required',
    })
  }
  return actor
}

/** Password satisfied by a prior unlock cookie (`access-pass.ts`), or by the right posted password (sets a 24h cookie). */
async function resolvePasswordGrant(event: H3Event, actor: Actor, slug: string, storedHash: string, password: string | undefined): Promise<boolean> {
  if (verifyAccessPass(getCookie(event, accessCookieName(slug)), slug, storedHash))
    return true
  if (!password)
    return false

  if (!hitRateLimit(`unlock:${clientAddress(event)}:${currentSpace()}:${slug}`, PASSWORD_ATTEMPTS, PASSWORD_WINDOW_MS)) {
    securityLog(event, 'deck-password-lockout', { deck: slug }, actor.login)
    throw createError({ statusCode: 429, statusMessage: 'Too many attempts, try again later' })
  }

  const valid = await verifyAccessPassword(password, storedHash)
  if (!valid)
    return false

  const signedHash = needsRehash(storedHash) ? await rehash(slug, storedHash, password) : storedHash
  const pass = mintAccessPass(slug, signedHash)
  setCookie(event, accessCookieName(slug), pass.value, {
    httpOnly: true,
    secure: serverConfig().secureCookies,
    sameSite: 'lax',
    path: '/',
    maxAge: pass.maxAge,
  })
  return true
}

/**
 * Hashes the password of a managed deck again with the current parameters, and
 * returns the hash the cookie signs. A hash read from the frontmatter of a deck
 * whose row is unmanaged stays as it is. When another unlock replaced the hash
 * first, its hash comes from the same password, and the cookie signs that one.
 */
async function rehash(slug: string, storedHash: string, password: string): Promise<string> {
  const meta = await useDeckMeta().get(slug)
  if (!meta?.managed || meta.accessPasswordHash !== storedHash)
    return storedHash
  const rehashed = await hashAccessPassword(password)
  if (await useDeckMeta().replacePasswordHash(slug, storedHash, rehashed))
    return rehashed
  return (await useDeckMeta().get(slug))?.accessPasswordHash ?? storedHash
}
