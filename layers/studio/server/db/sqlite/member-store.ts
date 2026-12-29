import type { MemberStore } from '#shared/access'
import type { SqliteDb } from './index.ts'
import { and, asc, eq, isNotNull, isNull, ne } from 'drizzle-orm'
import { shownMember } from '../identities.ts'
import { FolderMissingError } from '../ports.ts'
import { readRole } from '../stored-values.ts'
import { deckPermissions, projectPermissions, projects, spaceMembers, users } from './schema.ts'
import { shownLogin } from './shown-login.ts'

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
        .orderBy(asc(shownLogin))
        .all()
        .map(({ member, account }) => ({
          id: account.id,
          ...shownMember(account, member.invitedAs),
          role: readRole(member.role)!,
          lastLoginAt: account.lastLoginAt,
        }))
    },

    async join(userId, role) {
      db.insert(spaceMembers).values({ userId, role }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role }, setWhere: eq(spaceMembers.role, 'anonymous') }).run()
      return readRole(roleOf(userId)!.role)!
    },

    async invite({ userId, role, invitedAs, folder, grantedBy }) {
      return db.transaction((tx) => {
        const added = tx.insert(spaceMembers).values({ userId, role, invitedAs }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role, invitedAs }, setWhere: eq(spaceMembers.role, 'anonymous') }).returning({ role: spaceMembers.role }).get()
        if (!added)
          return false
        if (folder !== undefined) {
          if (!tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, folder), isNull(projects.deletedAt))).get())
            throw new FolderMissingError(folder)
          const grant = { role: 'viewer', grantedBy, createdAt: new Date(), expiresAt: null }
          tx.insert(projectPermissions).values({ projectSlug: folder, userId, ...grant }).onConflictDoUpdate({ target: [projectPermissions.spaceId, projectPermissions.projectSlug, projectPermissions.userId], set: grant }).run()
        }
        return true
      })
    },

    async visit(userId) {
      db.update(spaceMembers).set({ invitedAs: null }).where(and(eq(spaceMembers.userId, userId), isNotNull(spaceMembers.invitedAs))).run()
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
