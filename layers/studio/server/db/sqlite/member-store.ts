import type { MemberStore } from '#shared/access'
import type { SqliteDb } from './index.ts'
import { and, asc, eq, isNotNull, isNull, ne, notLike } from 'drizzle-orm'
import { storedAuthor } from '../../../shared/presentations/authors.ts'
import { INVITED_PATTERN, shownMember } from '../identities.ts'
import { FolderMissingError, LastOwnerError } from '../ports.ts'
import { readRole } from '../stored-values.ts'
import { deckPermissions, projectPermissions, projects, spaceMembers, users } from './schema.ts'
import { shownLogin } from './shown-login.ts'

/** `releaseRole` of `../postgres/member-store.ts`: a SQLite transaction runs alone, and locks no row. */
function releaseRole(tx: Pick<SqliteDb, 'select'>, userId: number): void {
  const member = tx.select({ role: spaceMembers.role }).from(spaceMembers).where(eq(spaceMembers.userId, userId)).get()
  if (member?.role !== 'owner')
    return
  const other = tx.select({ id: users.id })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(and(eq(spaceMembers.role, 'owner'), ne(spaceMembers.userId, userId), isNull(spaceMembers.invitedAs), notLike(users.providerId, INVITED_PATTERN), isNull(users.suspensionReason), isNull(users.closingAt)))
    .limit(1)
    .get()
  if (!other)
    throw new LastOwnerError(userId)
}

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
          const { login, id } = storedAuthor(grantedBy)
          const grant = { role: 'viewer', grantedBy: login, grantedById: id, createdAt: new Date(), expiresAt: null }
          tx.insert(projectPermissions).values({ projectSlug: folder, userId, ...grant }).onConflictDoUpdate({ target: [projectPermissions.spaceId, projectPermissions.projectSlug, projectPermissions.userId], set: grant }).run()
        }
        return true
      })
    },

    async visit(userId) {
      db.update(spaceMembers).set({ invitedAs: null }).where(and(eq(spaceMembers.userId, userId), isNotNull(spaceMembers.invitedAs))).run()
    },

    async setRole(userId, role) {
      db.transaction((tx) => {
        if (role !== 'owner')
          releaseRole(tx, userId)
        tx.insert(spaceMembers).values({ userId, role }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role } }).run()
      })
    },

    async leave(userId) {
      db.transaction((tx) => {
        releaseRole(tx, userId)
        tx.delete(deckPermissions).where(eq(deckPermissions.userId, userId)).run()
        tx.delete(projectPermissions).where(eq(projectPermissions.userId, userId)).run()
        tx.delete(spaceMembers).where(eq(spaceMembers.userId, userId)).run()
      })
    },
  }
}
