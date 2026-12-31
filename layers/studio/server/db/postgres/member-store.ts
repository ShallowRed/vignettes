import type { MemberStore } from '#shared/access'
import type { PostgresDb } from './index.ts'
import { and, asc, eq, isNotNull, isNull, ne } from 'drizzle-orm'
import { storedAuthor } from '../../../shared/presentations/authors.ts'
import { shownMember } from '../identities.ts'
import { AccountGoneError, FolderMissingError, LastOwnerError } from '../ports.ts'
import { readRole } from '../stored-values.ts'
import { hasOtherOpenOwner } from './owners.ts'
import { namesMissingRow } from './query-errors.ts'
import { lockSpace } from './quota.ts'
import { deckPermissions, projectPermissions, projects, spaceMembers, users } from './schema.ts'
import { shownLogin } from './shown-login.ts'

/** Lets the account lose its role in the space, whose row stays locked; throws {@link LastOwnerError} for its only open owner. */
async function releaseRole(tx: PostgresDb, userId: number): Promise<void> {
  const [member] = await tx.select({ role: spaceMembers.role }).from(spaceMembers).where(eq(spaceMembers.userId, userId))
  if (member?.role === 'owner' && !await hasOtherOpenOwner(tx, userId))
    throw new LastOwnerError(userId)
}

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
        .orderBy(asc(shownLogin))
      return rows.map(({ member, account }) => ({
        id: account.id,
        ...shownMember(account, member.invitedAs),
        role: readRole(member.role)!,
        lastLoginAt: account.lastLoginAt,
      }))
    },

    async join(userId, role) {
      return db.transaction(async (tx) => {
        await lockSpace(tx)
        await tx.insert(spaceMembers).values({ userId, role }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role }, setWhere: eq(spaceMembers.role, 'anonymous') })
        const [row] = await tx.select({ role: spaceMembers.role }).from(spaceMembers).where(eq(spaceMembers.userId, userId))
        return readRole(row!.role)!
      })
    },

    async invite({ userId, role, invitedAs, folder, grantedBy }) {
      return db.transaction(async (tx) => {
        await lockSpace(tx)
        const [added] = await tx.insert(spaceMembers).values({ userId, role, invitedAs }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role, invitedAs }, setWhere: eq(spaceMembers.role, 'anonymous') }).returning({ userId: spaceMembers.userId }).catch((error: unknown) => {
          throw namesMissingRow(error) ? new AccountGoneError(userId) : error
        })
        if (!added)
          return false
        if (folder !== undefined) {
          // The lock keeps the folder until the grant names it.
          const [found] = await tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, folder), isNull(projects.deletedAt))).for('key share')
          if (!found)
            throw new FolderMissingError(folder)
          const { login, id } = storedAuthor(grantedBy)
          const grant = { role: 'viewer', grantedBy: login, grantedById: id, createdAt: new Date(), expiresAt: null }
          await tx.insert(projectPermissions).values({ projectSlug: folder, userId, ...grant }).onConflictDoUpdate({ target: [projectPermissions.spaceId, projectPermissions.projectSlug, projectPermissions.userId], set: grant })
        }
        return true
      })
    },

    async visit(userId) {
      await db.update(spaceMembers).set({ invitedAs: null }).where(and(eq(spaceMembers.userId, userId), isNotNull(spaceMembers.invitedAs)))
    },

    async setRole(userId, role) {
      await db.transaction(async (tx) => {
        await lockSpace(tx)
        if (role !== 'owner')
          await releaseRole(tx, userId)
        await tx.insert(spaceMembers).values({ userId, role }).onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { role } })
      })
    },

    async leave(userId) {
      await db.transaction(async (tx) => {
        await lockSpace(tx)
        await releaseRole(tx, userId)
        await tx.delete(deckPermissions).where(eq(deckPermissions.userId, userId))
        await tx.delete(projectPermissions).where(eq(projectPermissions.userId, userId))
        await tx.delete(spaceMembers).where(eq(spaceMembers.userId, userId))
      })
    },
  }
}
