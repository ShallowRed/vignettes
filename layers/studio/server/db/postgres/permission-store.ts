import type { DeckGrant } from '#shared/access'
import type { Author } from '../../../shared/presentations/authors.ts'
import type { DeckGrantStore, GrantRecord } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { and, eq, gt, isNull, or } from 'drizzle-orm'
import { readAuthor, storedAuthor } from '../../../shared/presentations/authors.ts'
import { shownMember } from '../identities.ts'
import { readGrant } from '../stored-values.ts'
import { reserveDecks } from './quota.ts'
import { deckPermissions, decks, spaceMembers, users } from './schema.ts'
import { shownLogin } from './shown-login.ts'

/** An expired grant must not resolve; it stays listed so the owner can extend or drop it. */
const notExpired = (col: typeof deckPermissions.expiresAt) => or(isNull(col), gt(col, new Date()))

/** PostgreSQL adapter for per-deck permission grants. */
export function createPermissionStore(db: PostgresDb): DeckGrantStore {
  return {
    async get(slug: string, userId: number): Promise<DeckGrant | null> {
      const [row] = await db.select().from(deckPermissions).where(and(eq(deckPermissions.deckSlug, slug), eq(deckPermissions.userId, userId), notExpired(deckPermissions.expiresAt)))
      return row ? readGrant(row.role) : null
    },

    async listForDeck(slug: string): Promise<GrantRecord[]> {
      const rows = await db.select({
        userId: deckPermissions.userId,
        account: users,
        invitedAs: spaceMembers.invitedAs,
        role: deckPermissions.role,
        grantedBy: deckPermissions.grantedBy,
        createdAt: deckPermissions.createdAt,
        expiresAt: deckPermissions.expiresAt,
      })
        .from(deckPermissions)
        .innerJoin(users, eq(users.id, deckPermissions.userId))
        .leftJoin(spaceMembers, eq(spaceMembers.userId, deckPermissions.userId))
        .where(eq(deckPermissions.deckSlug, slug))
        .orderBy(deckPermissions.createdAt, shownLogin)
      return rows.map(({ account, invitedAs, ...grant }) => {
        const { login, invited } = shownMember(account, invitedAs)
        return { ...grant, login, role: readGrant(grant.role), grantedBy: readAuthor(grant.grantedBy), invited }
      })
    },

    async listForUser(userId: number): Promise<Map<string, DeckGrant>> {
      const rows = await db.select().from(deckPermissions).where(and(eq(deckPermissions.userId, userId), notExpired(deckPermissions.expiresAt)))
      return new Map(rows.map(r => [r.deckSlug, readGrant(r.role)]))
    },

    async set(slug: string, userId: number, role: DeckGrant, grantedBy: Author, expiresAt: Date | null = null): Promise<void> {
      const now = new Date()
      const { login, id } = storedAuthor(grantedBy)
      const granted = { grantedBy: login, grantedById: id }
      await db.transaction(async (tx) => {
        await reserveDecks(tx, [slug])
        // FK anchor for decks not yet in the database (file-only decks are grantable too).
        await tx.insert(decks)
          .values({ slug, title: slug, createdAt: now, updatedAt: now })
          .onConflictDoNothing({ target: [decks.spaceId, decks.slug] })
        await tx.insert(deckPermissions)
          .values({ deckSlug: slug, userId, role, ...granted, createdAt: now, expiresAt })
          .onConflictDoUpdate({
            target: [deckPermissions.spaceId, deckPermissions.deckSlug, deckPermissions.userId],
            set: { role, ...granted, createdAt: now, expiresAt },
          })
      })
    },

    async remove(slug: string, userId: number): Promise<void> {
      await db.delete(deckPermissions)
        .where(and(eq(deckPermissions.deckSlug, slug), eq(deckPermissions.userId, userId)))
    },
  }
}
