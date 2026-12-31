import type { DeckGrant } from '#shared/access'
import type { Author } from '../../../shared/presentations/authors.ts'
import type { GrantRecord, ProjectGrantStore } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { and, eq, gt, isNull, or } from 'drizzle-orm'
import { readAuthor, storedAuthor } from '../../../shared/presentations/authors.ts'
import { shownMember } from '../identities.ts'
import { readGrant } from '../stored-values.ts'
import { reserveFolders } from './quota.ts'
import { projectPermissions, projects, spaceMembers, users } from './schema.ts'
import { shownLogin } from './shown-login.ts'

/** An expired grant must not resolve; it stays listed so the owner can extend or drop it. */
const notExpired = (col: typeof projectPermissions.expiresAt) => or(isNull(col), gt(col, new Date()))

/** PostgreSQL adapter for project-scoped grants, a master key over every deck in the project. */
export function createProjectPermissionStore(db: PostgresDb): ProjectGrantStore {
  return {
    async get(slug: string, userId: number): Promise<DeckGrant | null> {
      const [row] = await db.select().from(projectPermissions).where(and(eq(projectPermissions.projectSlug, slug), eq(projectPermissions.userId, userId), notExpired(projectPermissions.expiresAt)))
      return row ? readGrant(row.role) : null
    },

    async listForProject(slug: string): Promise<GrantRecord[]> {
      const rows = await db.select({
        userId: projectPermissions.userId,
        account: users,
        invitedAs: spaceMembers.invitedAs,
        role: projectPermissions.role,
        grantedBy: projectPermissions.grantedBy,
        createdAt: projectPermissions.createdAt,
        expiresAt: projectPermissions.expiresAt,
      })
        .from(projectPermissions)
        .innerJoin(users, eq(users.id, projectPermissions.userId))
        .leftJoin(spaceMembers, eq(spaceMembers.userId, projectPermissions.userId))
        .where(eq(projectPermissions.projectSlug, slug))
        .orderBy(projectPermissions.createdAt, shownLogin)
      return rows.map(({ account, invitedAs, ...grant }) => {
        const { login, invited } = shownMember(account, invitedAs)
        return { ...grant, login, role: readGrant(grant.role), grantedBy: readAuthor(grant.grantedBy), invited }
      })
    },

    async listForUser(userId: number): Promise<Map<string, DeckGrant>> {
      const rows = await db.select().from(projectPermissions).where(and(eq(projectPermissions.userId, userId), notExpired(projectPermissions.expiresAt)))
      return new Map(rows.map(r => [r.projectSlug, readGrant(r.role)]))
    },

    async set(slug: string, userId: number, role: DeckGrant, grantedBy: Author, expiresAt: Date | null = null): Promise<void> {
      const now = new Date()
      const { login, id } = storedAuthor(grantedBy)
      const granted = { grantedBy: login, grantedById: id }
      await db.transaction(async (tx) => {
        await reserveFolders(tx, [slug])
        // FK anchor: a grant may name a project row that only existed in the registry.
        await tx.insert(projects)
          .values({ slug, title: slug, createdAt: now, updatedAt: now })
          .onConflictDoNothing({ target: [projects.spaceId, projects.slug] })
        await tx.insert(projectPermissions)
          .values({ projectSlug: slug, userId, role, ...granted, createdAt: now, expiresAt })
          .onConflictDoUpdate({
            target: [projectPermissions.spaceId, projectPermissions.projectSlug, projectPermissions.userId],
            set: { role, ...granted, createdAt: now, expiresAt },
          })
      })
    },

    async remove(slug: string, userId: number): Promise<void> {
      await db.delete(projectPermissions)
        .where(and(eq(projectPermissions.projectSlug, slug), eq(projectPermissions.userId, userId)))
    },
  }
}
