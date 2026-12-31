import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { DraftSnapshotSummary, SnapshotStore } from '../ports.ts'
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm'
import { readAuthor, storedAuthors } from '../../../shared/presentations/authors.ts'
import { snapshotsToDrop } from '../snapshot-retention.ts'
import { deckDraftSnapshots, users } from './schema.ts'

type Db = BetterSQLite3Database<Record<string, unknown>>

const { raw, ...described } = getTableColumns(deckDraftSnapshots)
/** What a list reads of each snapshot: everything but its text, whose weight the database gives. */
const LISTED = { ...described, bytes: sql<number>`length(cast(${raw} as blob))` }

function summary(row: Omit<typeof deckDraftSnapshots.$inferSelect, 'raw'> & { bytes: number }): DraftSnapshotSummary {
  return { id: row.id, createdAt: row.createdAt.getTime(), authors: row.authors.map(readAuthor), label: row.label, bytes: row.bytes }
}

/** SQLite adapter for the draft snapshots of a deck. */
export function createSnapshotStore(db: Db): SnapshotStore {
  return {
    async latest(slug) {
      const row = db.select({ ...LISTED, raw }).from(deckDraftSnapshots).where(eq(deckDraftSnapshots.deckSlug, slug)).orderBy(desc(deckDraftSnapshots.id)).get()
      return row ? { ...summary(row), raw: row.raw } : null
    },

    async add(slug, input) {
      const now = input.at ?? new Date()
      const ids = input.authors.flatMap(author => typeof author === 'string' ? [] : [author.id])
      return db.transaction((tx) => {
        // The room names its editors from memory: an account may be removed since.
        const accounts = tx.select({ id: users.id }).from(users).where(inArray(users.id, ids)).all()
        const { id } = tx.insert(deckDraftSnapshots)
          .values({ deckSlug: slug, raw: input.raw, ...storedAuthors(input.authors, accounts), label: input.label ?? null, createdAt: now })
          .returning({ id: deckDraftSnapshots.id })
          .get()!
        const rows = tx.select({ id: deckDraftSnapshots.id, createdAt: deckDraftSnapshots.createdAt, label: deckDraftSnapshots.label })
          .from(deckDraftSnapshots)
          .where(eq(deckDraftSnapshots.deckSlug, slug))
          .all()
        const drop = snapshotsToDrop(rows.map(row => ({ ...row, createdAt: row.createdAt.getTime() })), now.getTime())
        if (drop.length)
          tx.delete(deckDraftSnapshots).where(inArray(deckDraftSnapshots.id, drop)).run()
        return id
      })
    },

    async list(slug) {
      return db.select(LISTED).from(deckDraftSnapshots).where(eq(deckDraftSnapshots.deckSlug, slug)).orderBy(desc(deckDraftSnapshots.id)).all().map(summary)
    },

    async load(slug, id) {
      const row = db.select({ ...LISTED, raw }).from(deckDraftSnapshots).where(and(eq(deckDraftSnapshots.deckSlug, slug), eq(deckDraftSnapshots.id, id))).get()
      return row ? { ...summary(row), raw: row.raw } : null
    },
  }
}
