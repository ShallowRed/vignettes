import type { ErasedSpace, PurgeStore } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, like, lt, ne, or } from 'drizzle-orm'
import { FIRST_SPACE } from '../../../shared/spaces/index.ts'
import { INVITED_PATTERN } from '../identities.ts'
import { TABLE_OWNERS } from '../ownership.ts'
import { ErasedSpaceError, SpacesChangedError } from '../ports.ts'
import { ownedSpaces, removeAccount } from './account-store.ts'
import { asAccount, enterSpace } from './index.ts'
import { forgetRemoved, releaseUnused, takeReleased } from './media-release.ts'
import { readOtherOpenOwner, waitsForSuspendedOwner } from './owners.ts'
import { lockSpace, lockSpaces } from './quota.ts'
import { retryOnce } from './retry.ts'
import * as schema from './schema.ts'
import { PERSONAL_ACCOUNT, readOpenSpaces, SUSPENSION } from './space-store.ts'

const { decks, spaceMembers, spaces, users } = schema

/** How often the erasure of an account starts again when its spaces change meanwhile. */
const ERASURE_ATTEMPTS = 3

/** The tables of a space, each before the ones its foreign keys name. */
const SPACE_TABLES = TABLE_OWNERS.filter(entry => entry.owner === 'space').map(entry => schema[entry.table]).reverse()

const closedSpace = (before: Date) => and(ne(spaces.id, FIRST_SPACE), lt(spaces.closingAt, before), isNull(spaces.purgingAt), isNull(SUSPENSION), isNull(users.closingAt))
const closedAccount = (before: Date) => and(lt(users.closingAt, before), isNull(users.suspensionReason))
const oldInvitation = (before: Date) => and(like(users.providerId, INVITED_PATTERN), lt(users.createdAt, before), isNull(users.suspensionReason))

/** Whether a space may go (`PurgeStore`). Enters it. */
async function isSpaceDue(tx: PostgresDb, id: number, before: Date): Promise<boolean> {
  const closed = await tx.select({ id: spaces.id }).from(spaces).leftJoin(users, PERSONAL_ACCOUNT).where(and(eq(spaces.id, id), closedSpace(before)))
  if (closed.length === 0)
    return false
  await tx.execute(enterSpace(id))
  return !await waitsForSuspendedOwner(tx)
}

/** Whether an account may go (`PurgeStore`), in a transaction that has entered no space. */
async function isAccountDue(tx: PostgresDb, id: number, before: Date): Promise<boolean> {
  const closed = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, id), closedAccount(before)))
  if (closed.length === 0)
    return false
  const owned = await ownedSpaces(tx, id)
  const holding = await tx.select({ id: spaces.id, suspension: SUSPENSION })
    .from(spaces)
    .leftJoin(users, PERSONAL_ACCOUNT)
    .where(and(inArray(spaces.id, owned), or(isNotNull(SUSPENSION), and(eq(spaces.kind, 'team'), gte(spaces.closingAt, before)))))
  if (holding.some(space => space.suspension !== null))
    return false
  for (const space of holding) {
    await tx.execute(enterSpace(space.id))
    if (!await readOtherOpenOwner(tx, id))
      return false
  }
  return true
}

/** Whether an invited account may go (`PurgeStore`), in a transaction that has entered no space. */
async function isInvitationDue(tx: PostgresDb, id: number, before: Date): Promise<boolean> {
  const invited = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, id), oldInvitation(before)))
  if (invited.length === 0)
    return false
  await tx.execute(asAccount(id))
  return (await tx.select({ id: spaceMembers.spaceId }).from(spaceMembers).where(eq(spaceMembers.userId, id)).limit(1)).length === 0
}

/**
 * Deletes the rows of a space that the caller locked, and leaves its own row
 * without a name, a creator or a reason. `closedAt` is the date of its account,
 * for a space that closes with it.
 */
async function eraseRows(tx: PostgresDb, id: number, closedAt?: Date): Promise<ErasedSpace> {
  await tx.execute(enterSpace(id))
  const [held] = await tx.select({ decks: count() }).from(decks).where(eq(decks.spaceId, id))
  // The row security filters the rows too: the condition stands on its own.
  for (const table of SPACE_TABLES)
    await tx.delete(table).where(eq(table.spaceId, id))
  await tx.update(spaces).set({ name: '', createdBy: null, suspensionReason: null, publishes: false, purgingAt: new Date() }).where(eq(spaces.id, id))
  if (closedAt)
    await tx.update(spaces).set({ closingAt: closedAt }).where(and(eq(spaces.id, id), isNull(spaces.closingAt)))
  return { id, decks: held!.decks }
}

/** The spaces an account belongs to or created, by id, in a transaction that has entered no space. */
async function spacesAround(tx: PostgresDb, id: number): Promise<number[]> {
  await tx.execute(asAccount(id))
  const joined = tx.select({ id: spaceMembers.spaceId }).from(spaceMembers).where(eq(spaceMembers.userId, id))
  const rows = await tx.select({ id: spaces.id }).from(spaces).where(or(eq(spaces.createdBy, id), inArray(spaces.id, joined))).orderBy(asc(spaces.id))
  return rows.map(space => space.id)
}

/** Erases an account, or returns 'changed' when its spaces changed while the transaction waited for their locks. */
async function eraseClosedAccount(tx: PostgresDb, id: number, before: Date): Promise<{ space: ErasedSpace | null } | null | 'changed'> {
  const around = await spacesAround(tx, id)
  await lockSpaces(tx, around)
  const [account] = await tx.select({ id: users.id, login: users.login, closingAt: users.closingAt }).from(users).where(eq(users.id, id)).for('update')
  if ((await spacesAround(tx, id)).join() !== around.join())
    return 'changed'
  if (!account?.closingAt || !await isAccountDue(tx, id, before))
    return null
  const [personal] = await tx.select({ id: spaces.id }).from(spaces).where(and(eq(spaces.createdBy, id), eq(spaces.kind, 'personal')))
  const space = personal ? await eraseRows(tx, personal.id, account.closingAt) : null
  await removeAccount(tx, account)
  return { space }
}

/** PostgreSQL adapter for the end of the closed spaces and accounts: the only module that writes `purging_at` and `purged_at`. */
export function createPurgeStore(db: PostgresDb): PurgeStore {
  /** The candidates that `isDue` keeps, each read in a transaction of its own. */
  async function keepDue(candidates: { id: number }[], isDue: (tx: PostgresDb, id: number, before: Date) => Promise<boolean>, before: Date): Promise<number[]> {
    const due: number[] = []
    for (const { id } of candidates) {
      if (await db.transaction(tx => isDue(tx, id, before)))
        due.push(id)
    }
    return due
  }

  return {
    async due(before) {
      return {
        spaces: await keepDue(await db.select({ id: spaces.id }).from(spaces).leftJoin(users, PERSONAL_ACCOUNT).where(closedSpace(before)).orderBy(asc(spaces.id)), isSpaceDue, before),
        accounts: await keepDue(await db.select({ id: users.id }).from(users).where(closedAccount(before)).orderBy(asc(users.id)), isAccountDue, before),
      }
    },

    async dueInvitations(before) {
      return keepDue(await db.select({ id: users.id }).from(users).where(oldInvitation(before)).orderBy(asc(users.id)), isInvitationDue, before)
    },

    async eraseSpace(id, before) {
      try {
        return await retryOnce(() => db.transaction(async (tx) => {
          await tx.execute(enterSpace(id))
          await lockSpace(tx)
          return await isSpaceDue(tx, id, before) ? eraseRows(tx, id) : null
        }))
      }
      catch (error) {
        // Another container of the instance erased it meanwhile.
        if (error instanceof ErasedSpaceError)
          return null
        throw error
      }
    },

    async eraseAccount(id, before) {
      for (let attempt = 0; attempt < ERASURE_ATTEMPTS; attempt++) {
        const erased = await retryOnce(() => db.transaction(tx => eraseClosedAccount(tx, id, before)))
        if (erased !== 'changed')
          return erased
      }
      throw new SpacesChangedError()
    },

    eraseInvited: (id, before) => retryOnce(() => db.transaction(async (tx) => {
      const [account] = await tx.select({ id: users.id, login: users.login }).from(users).where(eq(users.id, id)).for('update')
      if (!account || !await isInvitationDue(tx, id, before))
        return false
      await removeAccount(tx, account)
      return true
    })),

    async pendingImages(before) {
      const rows = await db.select({ id: spaces.id }).from(spaces).where(and(lt(spaces.purgingAt, before), isNull(spaces.purgedAt))).orderBy(asc(spaces.id))
      return rows.map(space => space.id)
    },

    async imagesErased(id) {
      await db.update(spaces).set({ purgedAt: new Date() }).where(and(eq(spaces.id, id), isNotNull(spaces.purgingAt)))
    },

    openSpaces: () => readOpenSpaces(db),
    releaseUnused: (id, uploadedBefore) => releaseUnused(db, id, uploadedBefore),
    takeReleased: (id, releasedBefore) => takeReleased(db, id, releasedBefore),
    imagesRemoved: (id, takenAt) => forgetRemoved(db, id, takenAt),
  }
}
