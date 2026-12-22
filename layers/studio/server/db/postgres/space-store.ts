import type { SpaceStore } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { asc, eq } from 'drizzle-orm'
import { isSpaceName } from '../../../shared/origins/space-address.ts'
import { InvalidSpaceNameError, SpaceNameTakenError } from '../ports.ts'
import { spaceNames, spaces } from './schema.ts'

const COLUMNS = { id: spaces.id, slug: spaces.slug, name: spaces.name }

/** Records a name of a space, unless it has it already; throws when another space does. */
async function keepName(tx: PostgresDb, spaceId: number, name: string): Promise<void> {
  await tx.insert(spaceNames).values({ name, spaceId, createdAt: new Date() }).onConflictDoNothing()
  const [holder] = await tx.select({ id: spaceNames.spaceId }).from(spaceNames).where(eq(spaceNames.name, name))
  if (holder!.id !== spaceId)
    throw new SpaceNameTakenError(name)
}

/** PostgreSQL adapter for the spaces of the instance. */
export function createSpaceStore(db: PostgresDb): SpaceStore {
  return {
    list: () => db.select(COLUMNS).from(spaces).orderBy(asc(spaces.id)),

    async byName(name) {
      const [space] = await db.select(COLUMNS).from(spaceNames).innerJoin(spaces, eq(spaces.id, spaceNames.spaceId)).where(eq(spaceNames.name, name))
      return space ?? null
    },

    async create({ slug, name }) {
      if (!isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      return db.transaction(async (tx) => {
        const [space] = await tx.insert(spaces).values({ slug, name }).onConflictDoNothing().returning(COLUMNS)
        if (!space)
          throw new SpaceNameTakenError(slug)
        await keepName(tx, space.id, slug)
        return space
      })
    },

    async rename(id, slug, title) {
      if (!isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      await db.transaction(async (tx) => {
        await keepName(tx, id, slug)
        await tx.update(spaces).set({ slug, name: title }).where(eq(spaces.id, id))
      })
    },
  }
}
