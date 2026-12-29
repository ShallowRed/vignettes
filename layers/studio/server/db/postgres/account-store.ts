import type { AccountStore } from '#shared/access'
import type { PostgresDb } from './index.ts'
import { randomInt } from 'node:crypto'
import { and, asc, eq, ne, sql } from 'drizzle-orm'
import { FIRST_SPACE } from '../../../shared/spaces/index.ts'
import { handleKey, invitedPlaceholder, isInvitedPlaceholder } from '../identities.ts'
import { readRole } from '../stored-values.ts'
import { asAccount, enterSpace } from './index.ts'
import { commentMessages, commentThreads, deckPermissions, personalTokens, projectPermissions, spaceMembers, spaces, users } from './schema.ts'
import { PERSONAL_ACCOUNT, SUSPENSION } from './space-store.ts'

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

/** PostgreSQL adapter for the `AccountStore` port. */
export function createAccountStore(db: PostgresDb): AccountStore {
  /** The account of this provider whose login names the same handle, if any. */
  async function findAccountByHandle(provider: string, login: string) {
    const target = handleKey(provider, login)
    return (await db.select().from(users).where(eq(users.provider, provider))).find(row => handleKey(provider, row.login) === target)
  }

  return {
    async upsertOAuthLogin(identity, opts) {
      const now = new Date()
      const [existing] = await db.select({ id: users.id }).from(users).where(and(eq(users.provider, identity.provider), eq(users.providerId, identity.providerId)))
      if (existing) {
        await db.update(users)
          .set({
            login: identity.login,
            name: identity.name ?? null,
            avatarUrl: identity.avatarUrl ?? null,
            email: identity.email,
            lastLoginAt: now,
          })
          .where(eq(users.id, existing.id))
        return { id: existing.id }
      }
      // First login may claim an invited account; `../sqlite/account-store.ts` gives the rules.
      if (opts?.claimInvited) {
        const [placeholder] = await db.select().from(users).where(and(eq(users.provider, identity.provider), eq(users.providerId, invitedPlaceholder(identity.login))))
        const candidate = placeholder ?? await findAccountByHandle(identity.provider, identity.login)
        // Only an unclaimed placeholder may be taken over, a real account never.
        const stub = candidate && isInvitedPlaceholder(candidate.providerId) ? candidate : undefined
        if (stub) {
          await db.update(users)
            .set({
              providerId: identity.providerId,
              login: identity.login,
              name: identity.name ?? null,
              avatarUrl: identity.avatarUrl ?? null,
              email: identity.email,
              lastLoginAt: now,
            })
            .where(eq(users.id, stub.id))
          return { id: stub.id }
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
      const [row] = await db.select({ login: users.login, sessionVersion: users.sessionVersion, suspension: users.suspensionReason }).from(users).where(eq(users.id, id))
      return row ?? null
    },

    async endSessions(id) {
      await db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, id))
    },

    async setSuspension(id, reason) {
      await db.update(users).set({ suspensionReason: reason }).where(eq(users.id, id))
    },

    async remove(id) {
      return db.transaction(async (tx) => {
        const [row] = await tx.select({ id: users.id }).from(users).where(eq(users.id, id))
        if (!row)
          return false
        // The row security policies show the rows of the space set last in the
        // transaction: each space in turn.
        for (const space of await tx.select({ id: spaces.id }).from(spaces)) {
          await tx.execute(enterSpace(space.id))
          await tx.update(commentMessages).set({ authorUserId: null, authorLogin: null }).where(eq(commentMessages.authorUserId, id))
          await tx.update(commentThreads).set({ authorUserId: null, authorLogin: null }).where(eq(commentThreads.authorUserId, id))
          await tx.update(commentThreads).set({ resolvedByUserId: null, resolvedByLogin: null }).where(eq(commentThreads.resolvedByUserId, id))
          await tx.delete(deckPermissions).where(eq(deckPermissions.userId, id))
          await tx.delete(projectPermissions).where(eq(projectPermissions.userId, id))
          await tx.delete(spaceMembers).where(eq(spaceMembers.userId, id))
        }
        await tx.update(spaces).set({ createdBy: null }).where(eq(spaces.createdBy, id))
        await tx.delete(personalTokens).where(eq(personalTokens.userId, id))
        await tx.delete(users).where(eq(users.id, id))
        return true
      })
    },

    async spaces(id) {
      const rows = await db.transaction(async (tx) => {
        await tx.execute(asAccount(id))
        return tx.select({ id: spaces.id, slug: spaces.slug, name: spaces.name, kind: spaces.kind, role: spaceMembers.role, invitedAs: spaceMembers.invitedAs, suspension: SUSPENSION })
          .from(spaceMembers)
          .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
          .leftJoin(users, PERSONAL_ACCOUNT)
          .where(and(eq(spaceMembers.userId, id), ne(spaceMembers.role, 'anonymous')))
          .orderBy(asc(spaces.id))
      })
      return rows.map(({ suspension, invitedAs, ...space }) => ({ ...space, role: readRole(space.role)!, suspended: suspension !== null, invited: invitedAs !== null }))
    },
  }
}
