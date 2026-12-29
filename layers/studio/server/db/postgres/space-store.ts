import type { SpaceOpening } from '../../../shared/spaces/index.ts'
import type { Space, SpaceStore } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { and, asc, eq, isNotNull, ne, sql } from 'drizzle-orm'
import { isSpaceName } from '../../../shared/origins/space-address.ts'
import { FIRST_SPACE, limitsOf, openingRefusal, TEAM_LIMITS } from '../../../shared/spaces/index.ts'
import { DATA_MIGRATION_NAMES } from '../data-migrations.ts'
import { FirstSpaceError, InvalidSpaceNameError, SpaceNameTakenError, SpaceOpeningError } from '../ports.ts'
import { enterSpace } from './index.ts'
import { dataMigrations, decks, spaceMembers, spaceNames, spaces, users } from './schema.ts'

/** Joins the account of a personal space, whose suspension closes the space too. */
export const PERSONAL_ACCOUNT = and(eq(users.id, spaces.createdBy), eq(spaces.kind, 'personal'))
/** Why a space joined to {@link PERSONAL_ACCOUNT} answers nobody. */
export const SUSPENSION = sql<string | null>`coalesce(${spaces.suspensionReason}, ${users.suspensionReason})`

const STORED = { id: spaces.id, slug: spaces.slug, name: spaces.name, kind: spaces.kind, publishes: spaces.publishes, deckLimit: spaces.deckLimit, mediaLimitBytes: spaces.mediaLimitBytes }
const COLUMNS = { ...STORED, suspension: SUSPENSION }

/** Records a name of a space, unless it has it already; throws when another space does. */
async function keepName(tx: PostgresDb, spaceId: number, name: string): Promise<void> {
  await tx.insert(spaceNames).values({ name, spaceId, createdAt: new Date() }).onConflictDoNothing()
  const [holder] = await tx.select({ id: spaceNames.spaceId }).from(spaceNames).where(eq(spaceNames.name, name))
  if (holder!.id !== spaceId)
    throw new SpaceNameTakenError(name)
}

/**
 * Adds a space under its first name, and enters it for the rest of the
 * transaction; throws when another space has, or has had, that name. The next
 * start of the server would rewrite the decks of a space without its data migrations.
 */
async function insertSpace(tx: PostgresDb, values: typeof spaces.$inferInsert): Promise<Space> {
  const [space] = await tx.insert(spaces).values(values).onConflictDoNothing().returning(STORED)
  if (!space)
    throw new SpaceNameTakenError(values.slug)
  await keepName(tx, space.id, values.slug)
  await tx.execute(enterSpace(space.id))
  await tx.insert(dataMigrations).values(DATA_MIGRATION_NAMES.map(name => ({ spaceId: space.id, name, appliedAt: new Date() })))
  return { ...space, suspension: null }
}

/**
 * What the account may still create. With `lock`, its row stays locked until
 * the transaction ends: two creations of one account run one after the other,
 * and the second one counts the first.
 */
async function openingOf(tx: PostgresDb, account: number, { lock }: { lock: boolean }): Promise<SpaceOpening> {
  const query = tx.select({ email: users.email, created: users.spacesCreated }).from(users).where(eq(users.id, account))
  const [row] = await (lock ? query.for('no key update') : query)
  if (!row)
    throw new Error(`No account has the id ${account}`)
  const personal = await tx.select({ id: spaces.id }).from(spaces).where(and(eq(spaces.createdBy, account), eq(spaces.kind, 'personal')))
  return { emailVerified: row.email !== null, hasPersonal: personal.length > 0, created: row.created }
}

/** PostgreSQL adapter for the spaces of the instance. */
export function createSpaceStore(db: PostgresDb): SpaceStore {
  return {
    list: () => db.select(COLUMNS).from(spaces).leftJoin(users, PERSONAL_ACCOUNT).orderBy(asc(spaces.id)),

    async bySlug(slug) {
      const [space] = await db.select(COLUMNS).from(spaceNames).innerJoin(spaces, eq(spaces.id, spaceNames.spaceId)).leftJoin(users, PERSONAL_ACCOUNT).where(eq(spaceNames.name, slug))
      return space ?? null
    },

    async publishes(id) {
      const [space] = await db.select({ publishes: spaces.publishes }).from(spaces).where(eq(spaces.id, id))
      return space?.publishes ?? false
    },

    async create({ slug, name }) {
      if (!isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      return db.transaction(tx => insertSpace(tx, { slug, name, ...TEAM_LIMITS }))
    },

    opening: account => openingOf(db, account, { lock: false }),

    async open({ slug, name, kind, account }) {
      if (!isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      return db.transaction(async (tx) => {
        const opening = await openingOf(tx, account, { lock: true })
        const refusal = openingRefusal(kind, opening)
        if (refusal)
          throw new SpaceOpeningError(refusal)
        const space = await insertSpace(tx, { slug, name, kind, ...limitsOf(kind), createdAt: new Date(), createdBy: account })
        await tx.insert(spaceMembers).values({ spaceId: space.id, userId: account, role: 'owner' })
        await tx.update(users).set({ spacesCreated: opening.created + 1 }).where(eq(users.id, account))
        return space
      })
    },

    async kind(id) {
      const [space] = await db.select({ kind: spaces.kind }).from(spaces).where(eq(spaces.id, id))
      return space!.kind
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
      const [space] = await db.select({ reason: SUSPENSION }).from(spaces).leftJoin(users, PERSONAL_ACCOUNT).where(eq(spaces.id, id))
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
