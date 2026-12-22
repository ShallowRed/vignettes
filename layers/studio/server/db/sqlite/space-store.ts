import type { SpaceStore } from '../ports.ts'
import type { SqliteDb } from './index.ts'
import { asc, eq } from 'drizzle-orm'
import { isSpaceName } from '../../../shared/origins/space-address.ts'
import { InvalidSpaceNameError, SpaceNameTakenError } from '../ports.ts'
import { spaceNames, spaces } from './schema.ts'

const COLUMNS = { id: spaces.id, slug: spaces.slug, name: spaces.name }

/** SQLite adapter for the spaces of the instance. */
export function createSpaceStore(db: SqliteDb): SpaceStore {
  return {
    async list() {
      return db.select(COLUMNS).from(spaces).orderBy(asc(spaces.id)).all()
    },

    async byName(name) {
      return db.select(COLUMNS).from(spaceNames).innerJoin(spaces, eq(spaces.id, spaceNames.spaceId)).where(eq(spaceNames.name, name)).get() ?? null
    },

    async create({ slug, name }) {
      if (!isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      // The trigger `spaces_single_row` refuses it.
      return db.insert(spaces).values({ slug, name }).returning(COLUMNS).get()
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
  }
}
