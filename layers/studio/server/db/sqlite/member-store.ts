import type { MemberStore } from '#shared/access'
import type { SqliteDb } from './index.ts'
import { asc, eq, ne } from 'drizzle-orm'
import { isInvitedPlaceholder } from '../identities.ts'
import { readRole } from '../stored-values.ts'
import { deckPermissions, projectPermissions, spaceMembers, users } from './schema.ts'

/** SQLite adapter for the members of a space. */
export function createMemberStore(db: SqliteDb): MemberStore {
  const roleOf = (userId: number) => db.select({ role: spaceMembers.role }).from(spaceMembers).where(eq(spaceMembers.userId, userId)).get()

  return {
    async roleOf(userId) {
      const row = roleOf(userId)
      return row ? readRole(row.role) : null
    },

    async list() {
      return db.select({ member: spaceMembers, account: users })
        .from(spaceMembers)
        .innerJoin(users, eq(users.id, spaceMembers.userId))
        .where(ne(spaceMembers.role, 'anonymous'))
        .orderBy(asc(users.login))
        .all()
        .map(({ member, account }) => ({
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
      db.insert(spaceMembers).values({ userId, role }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role }, setWhere: eq(spaceMembers.role, 'anonymous') }).run()
      return readRole(roleOf(userId)!.role)!
    },

    async setRole(userId, role) {
      db.insert(spaceMembers).values({ userId, role }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role } }).run()
    },

    async leave(userId) {
      db.transaction((tx) => {
        tx.delete(deckPermissions).where(eq(deckPermissions.userId, userId)).run()
        tx.delete(projectPermissions).where(eq(projectPermissions.userId, userId)).run()
        tx.delete(spaceMembers).where(eq(spaceMembers.userId, userId)).run()
      })
    },
  }
}
