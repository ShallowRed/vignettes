import type { DraftSnapshotSummary, SnapshotStore } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm'
import { readAuthor, storedAuthors } from '../../../shared/presentations/authors.ts'
import { SNAPSHOT_TEXT_FACTOR } from '../../../shared/spaces/index.ts'
import { snapshotsToDrop } from '../snapshot-retention.ts'
import { limitTexts, lockSpace } from './quota.ts'
import { deckDraftSnapshots, users } from './schema.ts'

const { raw, ...described } = getTableColumns(deckDraftSnapshots)
/** What a list reads of each snapshot: everything but its text, whose weight the database gives. */
const LISTED = { ...described, bytes: sql<number>`octet_length(${raw})` }

function summary(row: Omit<typeof deckDraftSnapshots.$inferSelect, 'raw'> & { bytes: number }): DraftSnapshotSummary {
  return { id: row.id, createdAt: row.createdAt.getTime(), authors: row.authors.map(readAuthor), label: row.label, bytes: row.bytes }
}

/** PostgreSQL adapter for the draft snapshots of a deck. */
export function createSnapshotStore(db: PostgresDb): SnapshotStore {
  return {
    async latest(slug) {
      const [row] = await db.select({ ...LISTED, raw }).from(deckDraftSnapshots).where(eq(deckDraftSnapshots.deckSlug, slug)).orderBy(desc(deckDraftSnapshots.id)).limit(1)
      return row ? { ...summary(row), raw: row.raw } : null
    },

    async add(slug, input) {
      const now = input.at ?? new Date()
      const ids = input.authors.flatMap(author => typeof author === 'string' ? [] : [author.id])
      return db.transaction(async (tx) => {
        // Before the accounts, as every transaction that takes both.
        await lockSpace(tx)
        // The room names its editors from memory: an account may be removed since. The lock makes a removal wait, then empty this row too.
        const accounts = await tx.select({ id: users.id }).from(users).where(inArray(users.id, ids)).orderBy(users.id).for('key share')
        const [inserted] = await tx.insert(deckDraftSnapshots)
          .values({ deckSlug: slug, raw: input.raw, ...storedAuthors(input.authors, accounts), label: input.label ?? null, createdAt: now })
          .returning({ id: deckDraftSnapshots.id })
        const rows = await tx.select({ id: deckDraftSnapshots.id, createdAt: deckDraftSnapshots.createdAt, label: deckDraftSnapshots.label })
          .from(deckDraftSnapshots)
          .where(eq(deckDraftSnapshots.deckSlug, slug))
        const drop = snapshotsToDrop(rows.map(row => ({ ...row, createdAt: row.createdAt.getTime() })), now.getTime())
        if (drop.length)
          await tx.delete(deckDraftSnapshots).where(inArray(deckDraftSnapshots.id, drop))
        if (!input.onlyCopy)
          await limitTexts(tx, SNAPSHOT_TEXT_FACTOR)
        return inserted!.id
      })
    },

    async list(slug) {
      return (await db.select(LISTED).from(deckDraftSnapshots).where(eq(deckDraftSnapshots.deckSlug, slug)).orderBy(desc(deckDraftSnapshots.id))).map(summary)
    },

    async load(slug, id) {
      const [row] = await db.select({ ...LISTED, raw }).from(deckDraftSnapshots).where(and(eq(deckDraftSnapshots.deckSlug, slug), eq(deckDraftSnapshots.id, id)))
      return row ? { ...summary(row), raw: row.raw } : null
    },
  }
}
