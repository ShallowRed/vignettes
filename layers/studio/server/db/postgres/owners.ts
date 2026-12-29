import type { SQL } from 'drizzle-orm'
import type { PostgresDb } from './index.ts'
import { and, eq, isNotNull, isNull, ne, notLike } from 'drizzle-orm'
import { INVITED_PATTERN } from '../identities.ts'
import { spaceMembers, users } from './schema.ts'

/**
 * The open owners of the space of the transaction: the ones who have opened the
 * space, and whose account logged in and is neither suspended nor closed.
 */
function openOwners(tx: PostgresDb, which?: SQL) {
  return tx.select({ id: users.id })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(and(which, eq(spaceMembers.role, 'owner'), isNull(spaceMembers.invitedAs), notLike(users.providerId, INVITED_PATTERN), isNull(users.suspensionReason), isNull(users.closingAt)))
    .limit(1)
}

/** Whether the owners of the space are waiting for the end of a suspension: none is open, and one of them is suspended. */
export async function waitsForSuspendedOwner(tx: PostgresDb): Promise<boolean> {
  if ((await openOwners(tx)).length > 0)
    return false
  const suspended = await tx.select({ id: users.id })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(and(eq(spaceMembers.role, 'owner'), isNull(spaceMembers.invitedAs), isNotNull(users.suspensionReason)))
    .limit(1)
  return suspended.length > 0
}

/** Whether the space has an open owner other than this account, as a page shows it. */
export async function readOtherOpenOwner(tx: PostgresDb, account: number): Promise<boolean> {
  return (await openOwners(tx, ne(spaceMembers.userId, account))).length > 0
}

/**
 * `readOtherOpenOwner` for a transaction that takes an owner from the space. The
 * caller holds the lock of the space (`lockSpace`). The row of the owner it
 * finds stays locked, so that no other transaction closes that account before
 * this one ends.
 */
export async function hasOtherOpenOwner(tx: PostgresDb, account: number): Promise<boolean> {
  return (await openOwners(tx, ne(spaceMembers.userId, account)).for('share', { of: users })).length > 0
}

/** Whether this account is an open owner of the space, under the same locks as `hasOtherOpenOwner`. */
export async function isOpenOwner(tx: PostgresDb, account: number): Promise<boolean> {
  return (await openOwners(tx, eq(spaceMembers.userId, account)).for('share', { of: users })).length > 0
}
