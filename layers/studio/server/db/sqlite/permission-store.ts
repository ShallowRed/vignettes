import type { DeckGrant } from '#shared/access'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { Author } from '../../../shared/presentations/authors.ts'
import type { DeckGrantStore, GrantRecord } from '../ports.ts'
import { and, eq, gt, isNull, or } from 'drizzle-orm'
import { readAuthor, storedAuthor } from '../../../shared/presentations/authors.ts'
import { shownMember } from '../identities.ts'
import { readGrant } from '../stored-values.ts'
import { deckPermissions, decks, spaceMembers, users } from './schema.ts'

type Db = BetterSQLite3Database<Record<string, unknown>>

/** An expired grant must not resolve; it stays listed so the owner can extend or drop it. */
const notExpired = (col: typeof deckPermissions.expiresAt) => or(isNull(col), gt(col, new Date()))

/** SQLite adapter for per-deck permission grants. */
export function createPermissionStore(db: Db): DeckGrantStore {
  return {
    async get(slug: string, userId: number): Promise<DeckGrant | null> {
      const row = db.select().from(deckPermissions).where(and(eq(deckPermissions.deckSlug, slug), eq(deckPermissions.userId, userId), notExpired(deckPermissions.expiresAt))).get()
      return row ? readGrant(row.role) : null
    },

    async listForDeck(slug: string): Promise<GrantRecord[]> {
      return db.select({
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
        .all()
        .map(({ account, invitedAs, ...grant }) => {
          const { login, invited } = shownMember(account, invitedAs)
          return { ...grant, login, role: readGrant(grant.role), grantedBy: readAuthor(grant.grantedBy), invited }
        })
    },

    /** slug → grant, for catalog visibility in one lookup. */
    async listForUser(userId: number): Promise<Map<string, DeckGrant>> {
      const rows = db.select().from(deckPermissions).where(and(eq(deckPermissions.userId, userId), notExpired(deckPermissions.expiresAt))).all()
      return new Map(rows.map(r => [r.deckSlug, readGrant(r.role)]))
    },

    async set(slug: string, userId: number, role: DeckGrant, grantedBy: Author, expiresAt: Date | null = null): Promise<void> {
      const now = new Date()
      const { login, id } = storedAuthor(grantedBy)
      const granted = { grantedBy: login, grantedById: id }
      db.transaction((tx) => {
        // FK anchor for decks not yet in the database (file-only decks are grantable too).
        tx.insert(decks)
          .values({ slug, title: slug, createdAt: now, updatedAt: now })
          .onConflictDoNothing({ target: [decks.spaceId, decks.slug] })
          .run()
        tx.insert(deckPermissions)
          .values({ deckSlug: slug, userId, role, ...granted, createdAt: now, expiresAt })
          .onConflictDoUpdate({
            target: [deckPermissions.spaceId, deckPermissions.deckSlug, deckPermissions.userId],
            set: { role, ...granted, createdAt: now, expiresAt },
          })
          .run()
      })
    },

    async remove(slug: string, userId: number): Promise<void> {
      db.delete(deckPermissions)
        .where(and(eq(deckPermissions.deckSlug, slug), eq(deckPermissions.userId, userId)))
        .run()
    },
  }
}
