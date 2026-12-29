import type { SpaceStore } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { and, asc, eq, isNotNull, ne } from 'drizzle-orm'
import { isSpaceName } from '../../../shared/origins/space-address.ts'
import { FIRST_SPACE, TEAM_LIMITS } from '../../../shared/spaces/index.ts'
import { FirstSpaceError, InvalidSpaceNameError, SpaceNameTakenError } from '../ports.ts'
import { enterSpace } from './index.ts'
import { decks, spaceNames, spaces } from './schema.ts'

const COLUMNS = { id: spaces.id, slug: spaces.slug, name: spaces.name, publishes: spaces.publishes, suspension: spaces.suspensionReason, deckLimit: spaces.deckLimit, mediaLimitBytes: spaces.mediaLimitBytes }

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

    async bySlug(slug) {
      const [space] = await db.select(COLUMNS).from(spaceNames).innerJoin(spaces, eq(spaces.id, spaceNames.spaceId)).where(eq(spaceNames.name, slug))
      return space ?? null
    },

    async publishes(id) {
      const [space] = await db.select({ publishes: spaces.publishes }).from(spaces).where(eq(spaces.id, id))
      return space?.publishes ?? false
    },

    async create({ slug, name }) {
      if (!isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      return db.transaction(async (tx) => {
        const [space] = await tx.insert(spaces).values({ slug, name, ...TEAM_LIMITS }).onConflictDoNothing().returning(COLUMNS)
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

    async setPublishes(id, publishes) {
      return db.transaction(async (tx) => {
        const changed = await tx.update(spaces).set({ publishes }).where(and(eq(spaces.id, id), ne(spaces.publishes, publishes))).returning({ id: spaces.id })
        if (changed.length === 0)
          return false
        if (publishes) {
          await tx.execute(enterSpace(id))
          await tx.update(decks).set({ status: 'private', accessPasswordHash: null }).where(eq(decks.spaceId, id))
          // The access of a published deck that is not managed is the one of its text.
          await tx.update(decks).set({ managed: true }).where(and(eq(decks.spaceId, id), isNotNull(decks.publishedVersionId)))
        }
        return true
      })
    },

    async suspension(id) {
      const [space] = await db.select({ reason: spaces.suspensionReason }).from(spaces).where(eq(spaces.id, id))
      return space?.reason ?? null
    },

    async setSuspension(id, reason) {
      if (id === FIRST_SPACE)
        throw new FirstSpaceError('suspended')
      await db.update(spaces).set({ suspensionReason: reason }).where(eq(spaces.id, id))
    },

    async setLimits(id, limits) {
      if (id === FIRST_SPACE)
        throw new FirstSpaceError('limited')
      await db.update(spaces).set(limits).where(eq(spaces.id, id))
    },
  }
}
