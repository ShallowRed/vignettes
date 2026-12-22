import type { MemberStore } from '#shared/access'
import type { PostgresDb } from './index.ts'
import { asc, eq, ne } from 'drizzle-orm'
import { isInvitedPlaceholder } from '../identities.ts'
import { readRole } from '../stored-values.ts'
import { deckPermissions, projectPermissions, spaceMembers, users } from './schema.ts'

/** PostgreSQL adapter for the members of a space. */
export function createMemberStore(db: PostgresDb): MemberStore {
  return {
    async roleOf(userId) {
      const [row] = await db.select({ role: spaceMembers.role }).from(spaceMembers).where(eq(spaceMembers.userId, userId))
      return row ? readRole(row.role) : null
    },

    async list() {
      const rows = await db.select({ member: spaceMembers, account: users })
        .from(spaceMembers)
        .innerJoin(users, eq(users.id, spaceMembers.userId))
        .where(ne(spaceMembers.role, 'anonymous'))
        .orderBy(asc(users.login))
      return rows.map(({ member, account }) => ({
        id: account.id,
        login: account.login,
        name: account.name,
        avatarUrl: account.avatarUrl,
        role: readRole(member.role)!,
        lastLoginAt: account.lastLoginAt,
        invited: isInvitedPlaceholder(account.providerId),
      }))
    },

    async join(userId, role) {
      await db.insert(spaceMembers).values({ userId, role }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role }, setWhere: eq(spaceMembers.role, 'anonymous') })
      const [row] = await db.select({ role: spaceMembers.role }).from(spaceMembers).where(eq(spaceMembers.userId, userId))
      return readRole(row!.role)!
    },

    async setRole(userId, role) {
      await db.insert(spaceMembers).values({ userId, role }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role } })
    },

    async leave(userId) {
      await db.transaction(async (tx) => {
        await tx.delete(deckPermissions).where(eq(deckPermissions.userId, userId))
        await tx.delete(projectPermissions).where(eq(projectPermissions.userId, userId))
        await tx.delete(spaceMembers).where(eq(spaceMembers.userId, userId))
      })
    },
  }
}
