import type { AccountProfile, AccountSpace, AccountStore } from '#shared/access'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import type { AccountAuthor } from '../../../shared/presentations/authors.ts'
import type { SpaceRoom } from '../../../shared/spaces/index.ts'
import type { PostgresDb } from './index.ts'
import { randomInt } from 'node:crypto'
import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { isTechnicalAuthor, withoutAuthor } from '../../../shared/presentations/authors.ts'
import { closingEnd, FIRST_SPACE } from '../../../shared/spaces/index.ts'
import { handleKey, invitedPlaceholder, isInvitedPlaceholder } from '../identities.ts'
import { SoleOwnerError, SpacesChangedError, SuspendedSpaceError } from '../ports.ts'
import { readRole } from '../stored-values.ts'
import { asAccount, enterSpace } from './index.ts'
import { hasOtherOpenOwner, readOtherOpenOwner } from './owners.ts'
import { lockSpaces, spaceUsage } from './quota.ts'
import { retryOnce } from './retry.ts'
import { commentMessages, commentThreads, deckDraftSnapshots, deckPermissions, deckVersions, personalTokens, projectPermissions, spaceMembers, spaces, users } from './schema.ts'
import { CLOSING, PERSONAL_ACCOUNT, renewClosing, spacesOutOfNames, SUSPENSION } from './space-store.ts'

type NewUser = Omit<typeof users.$inferInsert, 'id'>

/**
 * Adds an account under an id drawn at random: ids that follow each other would
 * tell whether an invited account already existed. The range stands above the
 * ids of the earlier accounts and of the tools of the instance.
 */
async function insertUser(db: PostgresDb, values: NewUser): Promise<typeof users.$inferSelect> {
  for (;;) {
    const [row] = await db.insert(users).values({ ...values, id: randomInt(1_000_000_000, 2 ** 31) }).onConflictDoNothing({ target: users.id }).returning()
    if (row)
      return row
  }
}

/** How often the closing of an account starts again when its spaces change meanwhile. */
const CLOSING_ATTEMPTS = 3

/**
 * The spaces that the account owns and has come to, by id: an invitation alone
 * gives it no charge of a space. The policy `own_memberships` lists them until
 * the transaction enters a space.
 */
export async function ownedSpaces(tx: PostgresDb, id: number): Promise<number[]> {
  await tx.execute(asAccount(id))
  const rows = await tx.select({ id: spaceMembers.spaceId })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.userId, id), eq(spaceMembers.role, 'owner'), isNull(spaceMembers.invitedAs)))
    .orderBy(asc(spaceMembers.spaceId))
  return rows.map(space => space.id)
}

/**
 * Closes an account, or returns false when the spaces it owns changed while the
 * transaction waited for their locks.
 */
async function closeAccount(tx: PostgresDb, id: number): Promise<boolean> {
  const ids = await ownedSpaces(tx, id)
  await lockSpaces(tx, ids)
  await tx.select({ id: users.id }).from(users).where(eq(users.id, id)).for('no key update')
  if ((await ownedSpaces(tx, id)).join() !== ids.join())
    return false

  const held = await tx.select({ id: spaces.id, slug: spaces.slug, name: spaces.name, kind: spaces.kind, suspension: SUSPENSION, closing: CLOSING })
    .from(spaces)
    .leftJoin(users, PERSONAL_ACCOUNT)
    .where(inArray(spaces.id, ids))
    .orderBy(asc(spaces.id))
  const suspended = held.filter(space => space.kind === 'personal' && space.suspension !== null)
  const alone: typeof held = []
  for (const space of held) {
    if (space.kind === 'personal' || (space.closing !== null && space.suspension === null))
      continue
    await tx.execute(enterSpace(space.id))
    if (!await hasOtherOpenOwner(tx, id))
      (space.suspension === null ? alone : suspended).push(space)
  }
  if (suspended.length > 0)
    throw new SuspendedSpaceError(suspended)
  if (alone.length > 0)
    throw new SoleOwnerError(alone)

  const closingAt = new Date()
  await tx.update(users).set({ closingAt }).where(eq(users.id, id))
  // One date for both: the person reads until when the account and its space reopen.
  await tx.update(spaces).set({ closingAt }).where(and(eq(spaces.createdBy, id), eq(spaces.kind, 'personal'), isNotNull(spaces.closingAt)))
  return true
}

/**
 * Empties the name and the id of an account where the current space keeps them
 * as an author. A server before the ids wrote the login alone, which the account
 * may share with a script or a token (`TECHNICAL_AUTHORS`).
 */
async function removeAuthor(tx: PostgresDb, account: AccountAuthor): Promise<void> {
  const { id, login } = account
  const wrote = (authorId: AnyPgColumn, name: AnyPgColumn) => isTechnicalAuthor(login) ? eq(authorId, id) : or(eq(authorId, id), and(isNull(authorId), eq(name, login)))
  await tx.update(deckVersions).set({ publishedBy: '', publishedById: null }).where(wrote(deckVersions.publishedById, deckVersions.publishedBy))
  await tx.update(deckPermissions).set({ grantedBy: '', grantedById: null }).where(wrote(deckPermissions.grantedById, deckPermissions.grantedBy))
  await tx.update(projectPermissions).set({ grantedBy: '', grantedById: null }).where(wrote(projectPermissions.grantedById, projectPermissions.grantedBy))
  const snapshots = await tx.select({ id: deckDraftSnapshots.id, authors: deckDraftSnapshots.authors, authorIds: deckDraftSnapshots.authorIds })
    .from(deckDraftSnapshots)
    .where(or(sql`${deckDraftSnapshots.authorIds}::jsonb @> to_jsonb(${id}::integer)`, sql`${deckDraftSnapshots.authors}::jsonb @> to_jsonb(${login}::text)`))
  for (const { id: snapshot, ...authors } of snapshots)
    await tx.update(deckDraftSnapshots).set(withoutAuthor(authors, account)).where(eq(deckDraftSnapshots.id, snapshot))
}

/**
 * Removes an account, whose row the caller locked with the spaces it created:
 * its comments and its versions stay, without its name.
 */
export async function removeAccount(tx: PostgresDb, account: AccountAuthor): Promise<void> {
  const { id } = account
  // The row security policies show the rows of the space set last in the
  // transaction: each space in turn.
  for (const space of await tx.select({ id: spaces.id }).from(spaces).where(isNull(spaces.purgingAt))) {
    await tx.execute(enterSpace(space.id))
    await tx.update(commentMessages).set({ authorUserId: null, authorLogin: null }).where(eq(commentMessages.authorUserId, id))
    await tx.update(commentThreads).set({ authorUserId: null, authorLogin: null }).where(eq(commentThreads.authorUserId, id))
    await tx.update(commentThreads).set({ resolvedByUserId: null, resolvedByLogin: null }).where(eq(commentThreads.resolvedByUserId, id))
    await removeAuthor(tx, account)
    await tx.delete(deckPermissions).where(eq(deckPermissions.userId, id))
    await tx.delete(projectPermissions).where(eq(projectPermissions.userId, id))
    await tx.delete(spaceMembers).where(eq(spaceMembers.userId, id))
  }
  await tx.update(spaces).set({ createdBy: null }).where(eq(spaces.createdBy, id))
  await tx.delete(personalTokens).where(eq(personalTokens.userId, id))
  await tx.delete(users).where(eq(users.id, id))
}

/** What the space of the transaction holds of each limit it has. */
async function readRoom(tx: PostgresDb, limits: Partial<Record<SpaceRoom['of'], number | null>>): Promise<SpaceRoom[]> {
  if (Object.values(limits).every(limit => limit === null))
    return []
  const { decks, textBytes, imageBytes } = await spaceUsage(tx)
  return Object.entries({ decks, texts: textBytes, images: imageBytes }).flatMap(([of, used]) => {
    const limit = limits[of as SpaceRoom['of']] ?? null
    return limit === null ? [] : [{ of: of as SpaceRoom['of'], used, limit }]
  })
}

/** PostgreSQL adapter for the `AccountStore` port. */
export function createAccountStore(db: PostgresDb): AccountStore {
  /** The account of this provider whose login names the same handle, if any. */
  async function findAccountByHandle(provider: string, login: string) {
    const target = handleKey(provider, login)
    return (await db.select().from(users).where(eq(users.provider, provider))).find(row => handleKey(provider, row.login) === target)
  }

  /** The spaces the account is a member of, by id. */
  async function spacesOf(id: number): Promise<AccountSpace[]> {
    const rows = await db.transaction(async (tx) => {
      await tx.execute(asAccount(id))
      return tx.select({ id: spaces.id, slug: spaces.slug, name: spaces.name, kind: spaces.kind, role: spaceMembers.role, invitedAs: spaceMembers.invitedAs, suspension: SUSPENSION, closing: CLOSING })
        .from(spaceMembers)
        .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
        .leftJoin(users, PERSONAL_ACCOUNT)
        .where(and(eq(spaceMembers.userId, id), ne(spaceMembers.role, 'anonymous')))
        .orderBy(asc(spaces.id))
    })
    return rows.map(({ suspension, closing, invitedAs, ...space }) => ({ ...space, role: readRole(space.role)!, suspended: suspension !== null, closingUntil: closing && closingEnd(closing).toISOString(), invited: invitedAs !== null }))
  }

  /** Writes a login to its account, added when there is none; null when the instance erased that account meanwhile. */
  async function writeLogin(...[identity, opts]: Parameters<AccountStore['upsertOAuthLogin']>): Promise<{ id: number } | null> {
    const now = new Date()
    const [existing] = await db.select({ id: users.id }).from(users).where(and(eq(users.provider, identity.provider), eq(users.providerId, identity.providerId)))
    if (existing) {
      const updated = await db.update(users)
        .set({
          login: identity.login,
          name: identity.name ?? null,
          avatarUrl: identity.avatarUrl ?? null,
          email: identity.email,
          lastLoginAt: now,
        })
        .where(eq(users.id, existing.id))
        .returning({ id: users.id })
      return updated[0] ?? null
    }
    // First login may claim an invited account; `../sqlite/account-store.ts` gives the rules.
    if (opts?.claimInvited) {
      const [placeholder] = await db.select().from(users).where(and(eq(users.provider, identity.provider), eq(users.providerId, invitedPlaceholder(identity.login))))
      const candidate = placeholder ?? await findAccountByHandle(identity.provider, identity.login)
      // Only an unclaimed placeholder may be taken over, a real account never.
      const stub = candidate && isInvitedPlaceholder(candidate.providerId) ? candidate : undefined
      if (stub) {
        const claimed = await db.update(users)
          .set({
            providerId: identity.providerId,
            login: identity.login,
            name: identity.name ?? null,
            avatarUrl: identity.avatarUrl ?? null,
            email: identity.email,
            lastLoginAt: now,
          })
          .where(eq(users.id, stub.id))
          .returning({ id: users.id })
        return claimed[0] ?? null
      }
    }
    return db.transaction(async (tx) => {
      const first = (await tx.select({ id: users.id }).from(users).limit(1)).length === 0
      const row = await insertUser(tx, {
        provider: identity.provider,
        providerId: identity.providerId,
        login: identity.login,
        name: identity.name ?? null,
        avatarUrl: identity.avatarUrl ?? null,
        email: identity.email,
        createdAt: now,
        lastLoginAt: now,
      })
      if (first && opts?.firstIsOwner) {
        await tx.execute(enterSpace(FIRST_SPACE))
        await tx.insert(spaceMembers).values({ spaceId: FIRST_SPACE, userId: row.id, role: 'owner' })
      }
      return { id: row.id }
    })
  }

  return {
    async upsertOAuthLogin(identity, opts) {
      const account = await writeLogin(identity, opts) ?? await writeLogin(identity, opts)
      if (!account)
        throw new Error('The account of this login was erased twice')
      return account
    },

    async upsertOnLogin(profile) {
      const now = new Date()
      await db.insert(users)
        .values({
          id: profile.id,
          // As the SQLite 0010 backfill does, so the (provider, provider_id) unique
          // index holds: two synthetic accounts must not share ('github', '').
          provider: 'github',
          providerId: String(profile.id),
          login: profile.login,
          name: profile.name ?? null,
          avatarUrl: profile.avatarUrl ?? null,
          createdAt: now,
          lastLoginAt: now,
        })
        .onConflictDoUpdate({
          target: users.id,
          set: {
            login: profile.login,
            name: profile.name ?? null,
            avatarUrl: profile.avatarUrl ?? null,
            lastLoginAt: now,
          },
        })
    },

    async invite({ provider, handle }) {
      const login = handle.trim().toLowerCase()
      const now = new Date()
      // Find-or-invite: an existing account with this login, or the same handle
      // under another spelling, is returned untouched. Two invitations of one
      // person at the same time add one account, which the second one reads.
      const find = async () => (await db.select().from(users).where(eq(users.login, login)))[0] ?? await findAccountByHandle(provider, login)
      const placeholder = { provider, providerId: invitedPlaceholder(login), login, createdAt: now, lastLoginAt: now }
      const row = await find() ?? await insertUser(db, placeholder).catch(async (error) => {
        const added = await find()
        if (!added)
          throw error
        return added
      })
      return {
        id: row.id,
        login: row.login,
        name: row.name,
        avatarUrl: row.avatarUrl,
        lastLoginAt: row.lastLoginAt,
        invited: isInvitedPlaceholder(row.providerId),
      }
    },

    async getAccount(id) {
      const [row] = await db.select({ login: users.login, sessionVersion: users.sessionVersion, suspension: users.suspensionReason, closing: users.closingAt }).from(users).where(eq(users.id, id))
      return row ?? null
    },

    async profile(id) {
      const [row] = await db.select({ provider: users.provider, login: users.login, name: users.name, avatarUrl: users.avatarUrl, email: users.email }).from(users).where(eq(users.id, id))
      if (!row)
        return null
      const joined = await spacesOf(id)
      const ids = joined.map(space => space.id)
      const stored = new Map((await db.select({ id: spaces.id, closing: spaces.closingAt, decks: spaces.deckLimit, texts: spaces.textLimitBytes, images: spaces.mediaLimitBytes }).from(spaces).where(inArray(spaces.id, ids))).map(({ id: space, ...rest }) => [space, rest]))
      const fixed = await spacesOutOfNames(db, ids)
      return db.transaction(async (tx) => {
        const described: AccountProfile['spaces'] = []
        for (const space of joined) {
          const { closing = null, ...limits } = stored.get(space.id) ?? {}
          await tx.execute(enterSpace(space.id))
          described.push({
            ...space,
            soleOwner: space.role === 'owner' && !space.invited && !await readOtherOpenOwner(tx, id),
            closedItself: closing !== null,
            addressFixed: fixed.has(space.id),
            room: space.role === 'viewer' || space.invited || space.suspended || space.closingUntil ? [] : await readRoom(tx, limits),
          })
        }
        return { ...row, spaces: described }
      })
    },

    async close(id) {
      for (let attempt = 0; attempt < CLOSING_ATTEMPTS; attempt++) {
        if (await db.transaction(tx => closeAccount(tx, id)))
          return
      }
      throw new SpacesChangedError()
    },

    async reopen(id) {
      return db.transaction(async (tx) => {
        const personal = (await tx.select({ id: spaces.id }).from(spaces).where(and(eq(spaces.createdBy, id), eq(spaces.kind, 'personal')))).map(space => space.id)
        // The space before the account, as every transaction that takes both.
        await lockSpaces(tx, personal)
        const reopened = await tx.update(users).set({ closingAt: null }).where(eq(users.id, id)).returning({ id: users.id })
        if (reopened.length === 0)
          return false
        await renewClosing(tx, { spaces: personal })
        return true
      })
    },

    async endSessions(id) {
      await db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, id))
    },

    async setSuspension(id, reason) {
      await db.transaction(async (tx) => {
        // The spaces before the account, as every transaction that takes both.
        const owned = await ownedSpaces(tx, id)
        await lockSpaces(tx, owned)
        const [account] = await tx.select({ reason: users.suspensionReason }).from(users).where(eq(users.id, id)).for('no key update')
        await tx.update(users).set({ suspensionReason: reason }).where(eq(users.id, id))
        if (reason === null && account?.reason)
          await renewClosing(tx, { spaces: owned, account: id })
      })
    },

    remove: id => retryOnce(() => db.transaction(async (tx) => {
      // The spaces before the account, the order of every transaction that locks both.
      await lockSpaces(tx, (await tx.select({ id: spaces.id }).from(spaces).where(eq(spaces.createdBy, id))).map(space => space.id))
      const [account] = await tx.select({ id: users.id, login: users.login }).from(users).where(eq(users.id, id)).for('update')
      if (!account)
        return false
      await removeAccount(tx, account)
      return true
    })),

    spaces: spacesOf,
  }
}
