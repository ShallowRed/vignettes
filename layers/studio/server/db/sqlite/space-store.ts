import type { SpaceStore } from '../ports.ts'
import type { SqliteDb } from './index.ts'
import { and, asc, eq, isNotNull, ne } from 'drizzle-orm'
import { isSpaceName } from '../../../shared/origins/space-address.ts'
import { FirstSpaceError, InvalidSpaceNameError, SpaceNameTakenError } from '../ports.ts'
import { decks, spaceNames, spaces } from './schema.ts'

const COLUMNS = { id: spaces.id, slug: spaces.slug, name: spaces.name, kind: spaces.kind, publishes: spaces.publishes, suspension: spaces.suspensionReason, closing: spaces.closingAt, deckLimit: spaces.deckLimit, textLimitBytes: spaces.textLimitBytes, mediaLimitBytes: spaces.mediaLimitBytes }

/** SQLite adapter for the spaces of the instance. */
export function createSpaceStore(db: SqliteDb): SpaceStore {
  return {
    async list() {
      return db.select(COLUMNS).from(spaces).orderBy(asc(spaces.id)).all()
    },

    async bySlug(slug) {
      return db.select(COLUMNS).from(spaceNames).innerJoin(spaces, eq(spaces.id, spaceNames.spaceId)).where(eq(spaceNames.name, slug)).get() ?? null
    },

    async publishes(id) {
      return db.select({ publishes: spaces.publishes }).from(spaces).where(eq(spaces.id, id)).get()?.publishes ?? false
    },

    async create({ slug, name }) {
      if (!isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      // The trigger `spaces_single_row` refuses it.
      return db.insert(spaces).values({ slug, name }).returning(COLUMNS).get()
    },

    async opening() {
      throw new Error('A SQLite database holds a single space')
    },

    async open() {
      throw new Error('A SQLite database holds a single space')
    },

    async kind(id) {
      return db.select({ kind: spaces.kind }).from(spaces).where(eq(spaces.id, id)).get()!.kind
    },

    async rename(id, slug, title) {
      if (!isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      db.transaction((tx) => {
        tx.insert(spaceNames).values({ name: slug, spaceId: id, createdAt: new Date() }).onConflictDoNothing().run()
        const holder = tx.select({ id: spaceNames.spaceId }).from(spaceNames).where(eq(spaceNames.name, slug)).get()
        if (holder!.id !== id)
          throw new SpaceNameTakenError(slug)
        tx.update(spaces).set({ slug, name: title }).where(eq(spaces.id, id)).run()
      })
    },

    async setTitle(id, title) {
      db.update(spaces).set({ name: title }).where(eq(spaces.id, id)).run()
    },

    async setPublishes(id, publishes) {
      return db.transaction((tx) => {
        const { changes } = tx.update(spaces).set({ publishes }).where(and(eq(spaces.id, id), ne(spaces.publishes, publishes))).run()
        if (changes === 0)
          return false
        if (publishes) {
          tx.update(decks).set({ status: 'private', accessPasswordHash: null }).run()
          // The access of a published deck that is not managed is the one of its text.
          tx.update(decks).set({ managed: true }).where(isNotNull(decks.publishedVersionId)).run()
        }
        return true
      })
    },

    // A SQLite database holds the first space alone, which stays open and has no limit.
    async state() {
      return { suspension: null, closing: null, erased: false }
    },

    async close() {
      throw new FirstSpaceError('closed')
    },

    async reopen() {
      throw new FirstSpaceError('closed')
    },

    async setSuspension() {
      throw new FirstSpaceError('suspended')
    },

    async setLimits() {
      throw new FirstSpaceError('limited')
    },
  }
}
