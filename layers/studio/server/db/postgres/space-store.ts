import type { SpaceOpening } from '../../../shared/spaces/index.ts'
import type { Space, SpaceStore } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { isSpaceName } from '../../../shared/origins/space-address.ts'
import { closingEnd, FIRST_SPACE, limitsOf, MAX_SPACE_NAMES, openingRefusal, TEAM_LIMITS } from '../../../shared/spaces/index.ts'
import { DATA_MIGRATION_NAMES } from '../data-migrations.ts'
import { FirstSpaceError, InvalidSpaceNameError, SpaceNameLimitError, SpaceNameTakenError, SpaceOpeningError, SuspendedSpaceError } from '../ports.ts'
import { enterSpace } from './index.ts'
import { isOpenOwner } from './owners.ts'
import { lockSpace } from './quota.ts'
import { retryOnce } from './retry.ts'
import { dataMigrations, decks, spaceMembers, spaceNames, spaces, users } from './schema.ts'

/** Joins the account of a personal space, whose suspension closes the space too. */
export const PERSONAL_ACCOUNT = and(eq(users.id, spaces.createdBy), eq(spaces.kind, 'personal'))
/** Why a space joined to {@link PERSONAL_ACCOUNT} answers nobody. */
export const SUSPENSION = sql<string | null>`coalesce(${spaces.suspensionReason}, ${users.suspensionReason})`

/** When a space joined to {@link PERSONAL_ACCOUNT} was closed: a personal space closes with its account too. */
export const CLOSING = sql<Date | null>`coalesce(${spaces.closingAt}, ${users.closingAt})`.mapWith(spaces.closingAt)

/** The ids of the spaces that are neither suspended, closed nor erased, the first one excepted; with an id, that space alone, when it is one of them. */
export async function readOpenSpaces(db: PostgresDb, id?: number): Promise<number[]> {
  const rows = await db.select({ id: spaces.id })
    .from(spaces)
    .leftJoin(users, PERSONAL_ACCOUNT)
    .where(and(ne(spaces.id, FIRST_SPACE), isNull(spaces.purgingAt), isNull(SUSPENSION), isNull(CLOSING), id === undefined ? undefined : eq(spaces.id, id)))
    .orderBy(asc(spaces.id))
  return rows.map(space => space.id)
}

/**
 * Gives spaces and an account the whole `CLOSING_DAYS` again, where a person
 * closed them: their owner could not reopen them while they were suspended, or
 * while the account of that owner was closed.
 */
export async function renewClosing(tx: PostgresDb, { spaces: ids, account }: { spaces: number[], account?: number }): Promise<void> {
  const closingAt = new Date()
  if (ids.length > 0)
    await tx.update(spaces).set({ closingAt }).where(and(inArray(spaces.id, ids), isNotNull(spaces.closingAt)))
  if (account !== undefined)
    await tx.update(users).set({ closingAt }).where(and(eq(users.id, account), isNotNull(users.closingAt)))
}

const STORED = { id: spaces.id, slug: spaces.slug, name: spaces.name, kind: spaces.kind, publishes: spaces.publishes, deckLimit: spaces.deckLimit, textLimitBytes: spaces.textLimitBytes, mediaLimitBytes: spaces.mediaLimitBytes }
const COLUMNS = { ...STORED, suspension: SUSPENSION, closing: CLOSING }

/** Records a name of a space, unless it has it already; throws when another space does. */
async function keepName(tx: PostgresDb, spaceId: number, name: string): Promise<void> {
  await tx.insert(spaceNames).values({ name, spaceId, createdAt: new Date() }).onConflictDoNothing()
  const [holder] = await tx.select({ id: spaceNames.spaceId }).from(spaceNames).where(eq(spaceNames.name, name))
  if (holder!.id !== spaceId)
    throw new SpaceNameTakenError(name)
}

/**
 * The ones of these spaces that have had `MAX_SPACE_NAMES` names. The migration
 * gave the first space `default`, which no address takes and which does not count.
 */
export async function spacesOutOfNames(db: PostgresDb, ids: number[]): Promise<Set<number>> {
  const rows = await db.select({ id: spaceNames.spaceId })
    .from(spaceNames)
    .where(and(inArray(spaceNames.spaceId, ids), ne(spaceNames.name, 'default')))
    .groupBy(spaceNames.spaceId)
    .having(gte(count(), MAX_SPACE_NAMES))
  return new Set(rows.map(space => space.id))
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
  return { ...space, suspension: null, closing: null }
}

/**
 * What the account may still create. With `lock`, its row stays locked until
 * the transaction ends: two creations of one account run one after the other,
 * and the second one counts the first.
 */
async function openingOf(tx: PostgresDb, account: number, { lock }: { lock: boolean }): Promise<SpaceOpening> {
  const query = tx.select({ email: users.email, created: users.spacesCreated }).from(users).where(and(eq(users.id, account), isNull(users.closingAt)))
  const [row] = await (lock ? query.for('no key update') : query)
  if (!row)
    throw new Error(`No open account has the id ${account}`)
  const [personal] = await tx.select({ closing: spaces.closingAt }).from(spaces).where(and(eq(spaces.createdBy, account), eq(spaces.kind, 'personal')))
  return { emailVerified: row.email !== null, hasPersonal: personal !== undefined, personalClosingUntil: personal?.closing ? closingEnd(personal.closing).toISOString() : null, created: row.created }
}

/** PostgreSQL adapter for the spaces of the instance. */
export function createSpaceStore(db: PostgresDb): SpaceStore {
  /** Sets when a space was closed, for an account that is an open owner of it; false for another account. */
  async function setClosing(id: number, account: number, closingAt: Date | null): Promise<boolean> {
    if (id === FIRST_SPACE)
      throw new FirstSpaceError('closed')
    return db.transaction(async (tx) => {
      await tx.execute(enterSpace(id))
      await lockSpace(tx)
      if (!await isOpenOwner(tx, account))
        return false
      // Read under the lock: the operator may have suspended the space while this transaction waited.
      const [space] = await tx.select(COLUMNS).from(spaces).leftJoin(users, PERSONAL_ACCOUNT).where(eq(spaces.id, id))
      if (space!.suspension !== null)
        throw new SuspendedSpaceError([space!])
      // A second request to close it keeps the first date.
      if (closingAt === null || space!.closing === null)
        await tx.update(spaces).set({ closingAt }).where(eq(spaces.id, id))
      return true
    })
  }

  return {
    list: () => db.select(COLUMNS).from(spaces).leftJoin(users, PERSONAL_ACCOUNT).where(isNull(spaces.purgingAt)).orderBy(asc(spaces.id)),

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
      return retryOnce(() => db.transaction(async (tx) => {
        const opening = await openingOf(tx, account, { lock: true })
        const refusal = openingRefusal(kind, opening)
        if (refusal)
          throw new SpaceOpeningError(refusal)
        const space = await insertSpace(tx, { slug, name, kind, ...limitsOf(kind), createdAt: new Date(), createdBy: account })
        await tx.insert(spaceMembers).values({ spaceId: space.id, userId: account, role: 'owner' })
        await tx.update(users).set({ spacesCreated: opening.created + 1 }).where(eq(users.id, account))
        return space
      }))
    },

    async kind(id) {
      const [space] = await db.select({ kind: spaces.kind }).from(spaces).where(eq(spaces.id, id))
      return space!.kind
    },

    async rename(id, slug, title) {
      if (!isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      await retryOnce(() => db.transaction(async (tx) => {
        await tx.execute(enterSpace(id))
        await lockSpace(tx)
        await keepName(tx, id, slug)
        await tx.update(spaces).set({ slug, name: title }).where(eq(spaces.id, id))
      }))
    },

    async edit(id, account, { title, slug }) {
      if (slug !== undefined && !isSpaceName(slug))
        throw new InvalidSpaceNameError(slug)
      return retryOnce(() => db.transaction(async (tx) => {
        await tx.execute(enterSpace(id))
        await lockSpace(tx)
        if (!await isOpenOwner(tx, account))
          return false
        if (slug !== undefined) {
          const [held] = await tx.select({ id: spaceNames.spaceId }).from(spaceNames).where(eq(spaceNames.name, slug))
          if (!held && (await spacesOutOfNames(tx, [id])).has(id))
            throw new SpaceNameLimitError(id)
          await keepName(tx, id, slug)
        }
        await tx.update(spaces).set({ slug, name: title }).where(eq(spaces.id, id))
        return true
      }))
    },

    async setPublishes(id, publishes) {
      return db.transaction(async (tx) => {
        await tx.execute(enterSpace(id))
        await lockSpace(tx)
        const changed = await tx.update(spaces).set({ publishes }).where(and(eq(spaces.id, id), ne(spaces.publishes, publishes))).returning({ id: spaces.id })
        if (changed.length === 0)
          return false
        if (publishes) {
          await tx.update(decks).set({ status: 'private', accessPasswordHash: null }).where(eq(decks.spaceId, id))
          // The access of a published deck that is not managed is the one of its text.
          await tx.update(decks).set({ managed: true }).where(and(eq(decks.spaceId, id), isNotNull(decks.publishedVersionId)))
        }
        return true
      })
    },

    async state(id) {
      const [space] = await db.select({ suspension: SUSPENSION, closing: CLOSING, purging: spaces.purgingAt }).from(spaces).leftJoin(users, PERSONAL_ACCOUNT).where(eq(spaces.id, id))
      const { purging, ...state } = space!
      return { ...state, erased: purging !== null }
    },

    close: (id, account) => setClosing(id, account, new Date()),
    reopen: (id, account) => setClosing(id, account, null),

    async setSuspension(id, reason) {
      if (id === FIRST_SPACE)
        throw new FirstSpaceError('suspended')
      await db.transaction(async (tx) => {
        await tx.execute(enterSpace(id))
        await lockSpace(tx)
        const [space] = await tx.select({ kind: spaces.kind, createdBy: spaces.createdBy, reason: spaces.suspensionReason }).from(spaces).where(eq(spaces.id, id))
        await tx.update(spaces).set({ suspensionReason: reason }).where(eq(spaces.id, id))
        if (reason === null && space?.reason)
          await renewClosing(tx, { spaces: [id], account: space.kind === 'personal' && space.createdBy !== null ? space.createdBy : undefined })
      })
    },

    async setLimits(id, limits) {
      if (id === FIRST_SPACE)
        throw new FirstSpaceError('limited')
      await db.transaction(async (tx) => {
        await tx.execute(enterSpace(id))
        await lockSpace(tx)
        await tx.update(spaces).set(limits).where(eq(spaces.id, id))
      })
    },
  }
}
