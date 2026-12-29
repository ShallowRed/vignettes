import type { AccountStore } from '#shared/access'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core'
import type { AccountAuthor } from '../../../shared/presentations/authors.ts'
import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm'
import { isTechnicalAuthor, withoutAuthor } from '../../../shared/presentations/authors.ts'
import { FIRST_SPACE } from '../../../shared/spaces/index.ts'
import { handleKey, invitedPlaceholder, isInvitedPlaceholder } from '../identities.ts'
import { readRole } from '../stored-values.ts'
import { commentMessages, commentThreads, deckDraftSnapshots, deckPermissions, deckVersions, personalTokens, projectPermissions, spaceMembers, spaces, users } from './schema.ts'

type Db = BetterSQLite3Database<Record<string, unknown>>

/** Empties the name and the id of an account where the rows keep them as an author, as `../postgres/account-store.ts` explains. */
function removeAuthor(tx: Pick<Db, 'select' | 'update'>, account: AccountAuthor): void {
  const { id, login } = account
  const wrote = (authorId: AnySQLiteColumn, name: AnySQLiteColumn) => isTechnicalAuthor(login) ? eq(authorId, id) : or(eq(authorId, id), and(isNull(authorId), eq(name, login)))
  tx.update(deckVersions).set({ publishedBy: '', publishedById: null }).where(wrote(deckVersions.publishedById, deckVersions.publishedBy)).run()
  tx.update(deckPermissions).set({ grantedBy: '', grantedById: null }).where(wrote(deckPermissions.grantedById, deckPermissions.grantedBy)).run()
  tx.update(projectPermissions).set({ grantedBy: '', grantedById: null }).where(wrote(projectPermissions.grantedById, projectPermissions.grantedBy)).run()
  const snapshots = tx.select({ id: deckDraftSnapshots.id, authors: deckDraftSnapshots.authors, authorIds: deckDraftSnapshots.authorIds })
    .from(deckDraftSnapshots)
    .where(or(sql`${id} in (select value from json_each(${deckDraftSnapshots.authorIds}))`, sql`${login} in (select value from json_each(${deckDraftSnapshots.authors}))`))
    .all()
  for (const { id: snapshot, ...authors } of snapshots)
    tx.update(deckDraftSnapshots).set(withoutAuthor(authors, account)).where(eq(deckDraftSnapshots.id, snapshot)).run()
}

/** SQLite adapter for the `AccountStore` port (factory over a drizzle handle). */
export function createAccountStore(db: Db): AccountStore {
  /** The account of this provider whose login names the same handle, if any. */
  function findAccountByHandle(provider: string, login: string) {
    const target = handleKey(provider, login)
    return db.select().from(users).where(eq(users.provider, provider)).all().find(row => handleKey(provider, row.login) === target)
  }

  return {
    async upsertOAuthLogin(identity, opts) {
      const now = new Date()
      const existing = db.select({ id: users.id }).from(users).where(and(eq(users.provider, identity.provider), eq(users.providerId, identity.providerId))).get()
      if (existing) {
        db.update(users)
          .set({
            login: identity.login,
            name: identity.name ?? null,
            avatarUrl: identity.avatarUrl ?? null,
            email: identity.email,
            lastLoginAt: now,
          })
          .where(eq(users.id, existing.id))
          .run()
        return { id: existing.id }
      }
      // First login may claim an invited account: same provider, login matched,
      // and the caller vouched for the email (claimInvited). The placeholder
      // identity becomes the real one; memberships and grants carry over. Exact
      // match first, then the same-inbox fallback (gmail dot/plus spellings).
      if (opts?.claimInvited) {
        const candidate = db.select().from(users).where(and(eq(users.provider, identity.provider), eq(users.providerId, invitedPlaceholder(identity.login)))).get()
          ?? findAccountByHandle(identity.provider, identity.login)
        // Only an unclaimed placeholder may be taken over, a real account never.
        const stub = candidate && isInvitedPlaceholder(candidate.providerId) ? candidate : undefined
        if (stub) {
          db.update(users)
            .set({
              providerId: identity.providerId,
              // Google's canonical spelling replaces whatever the owner typed.
              login: identity.login,
              name: identity.name ?? null,
              avatarUrl: identity.avatarUrl ?? null,
              email: identity.email,
              lastLoginAt: now,
            })
            .where(eq(users.id, stub.id))
            .run()
          return { id: stub.id }
        }
      }
      return db.transaction((tx) => {
        const first = !tx.select({ id: users.id }).from(users).limit(1).get()
        // No explicit id: AUTOINCREMENT mints one above every id ever given, the
        // historical GitHub ids and the ids of removed accounts included.
        const row = tx.insert(users)
          .values({
            provider: identity.provider,
            providerId: identity.providerId,
            login: identity.login,
            name: identity.name ?? null,
            avatarUrl: identity.avatarUrl ?? null,
            email: identity.email,
            createdAt: now,
            lastLoginAt: now,
          })
          .returning({ id: users.id })
          .get()!
        if (first && opts?.firstIsOwner)
          tx.insert(spaceMembers).values({ spaceId: FIRST_SPACE, userId: row.id, role: 'owner' }).run()
        return { id: row.id }
      })
    },

    async upsertOnLogin(profile) {
      const now = new Date()
      return db.transaction((tx) => {
        tx.insert(users)
          .values({
            id: profile.id,
            // Mirror the 0010 backfill so the (provider, provider_id) unique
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
          .run()
      })
    },

    async invite({ provider, handle }) {
      const login = handle.trim().toLowerCase()
      const now = new Date()
      // Find-or-invite: an existing account (real or already invited) with this
      // login, or the same handle under another spelling, is returned
      // untouched; inviting twice must not reset anything or split one identity
      // across two accounts.
      const existing = db.select().from(users).where(eq(users.login, login)).get()
        ?? findAccountByHandle(provider, login)
      const row = existing ?? db.insert(users)
        .values({
          provider,
          providerId: invitedPlaceholder(login),
          login,
          createdAt: now,
          lastLoginAt: now,
        })
        .returning()
        .get()!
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
      return db.select({ login: users.login, sessionVersion: users.sessionVersion, suspension: users.suspensionReason, closing: users.closingAt }).from(users).where(eq(users.id, id)).get() ?? null
    },

    // `assertSpaceAddresses` answers 404 before the routes of an account reach SQLite.
    async profile() {
      throw new Error('A SQLite database holds a single space')
    },

    async close() {
      throw new Error('A SQLite database holds a single space')
    },

    async reopen() {
      throw new Error('A SQLite database holds a single space')
    },

    async endSessions(id) {
      db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, id)).run()
    },

    async setSuspension(id, reason) {
      db.update(users).set({ suspensionReason: reason }).where(eq(users.id, id)).run()
    },

    async remove(id) {
      const row = db.select({ id: users.id, login: users.login }).from(users).where(eq(users.id, id)).get()
      if (!row)
        return false
      // A SQLite database holds a single space, whose rows these statements reach.
      db.transaction((tx) => {
        tx.update(commentMessages).set({ authorUserId: null, authorLogin: null }).where(eq(commentMessages.authorUserId, id)).run()
        tx.update(commentThreads).set({ authorUserId: null, authorLogin: null }).where(eq(commentThreads.authorUserId, id)).run()
        tx.update(commentThreads).set({ resolvedByUserId: null, resolvedByLogin: null }).where(eq(commentThreads.resolvedByUserId, id)).run()
        removeAuthor(tx, row)
        tx.delete(deckPermissions).where(eq(deckPermissions.userId, id)).run()
        tx.delete(projectPermissions).where(eq(projectPermissions.userId, id)).run()
        tx.delete(spaceMembers).where(eq(spaceMembers.userId, id)).run()
        tx.update(spaces).set({ createdBy: null }).where(eq(spaces.createdBy, id)).run()
        tx.delete(personalTokens).where(eq(personalTokens.userId, id)).run()
        tx.delete(users).where(eq(users.id, id)).run()
      })
      return true
    },

    async spaces(id) {
      return db.select({ id: spaces.id, slug: spaces.slug, name: spaces.name, kind: spaces.kind, role: spaceMembers.role, invitedAs: spaceMembers.invitedAs, suspension: spaces.suspensionReason })
        .from(spaceMembers)
        .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
        .where(and(eq(spaceMembers.userId, id), ne(spaceMembers.role, 'anonymous')))
        .orderBy(asc(spaces.id))
        .all()
        .map(({ suspension, invitedAs, ...space }) => ({ ...space, role: readRole(space.role)!, suspended: suspension !== null, closingUntil: null, invited: invitedAs !== null }))
    },
  }
}
