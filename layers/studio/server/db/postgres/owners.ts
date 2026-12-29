import type { PostgresDb } from './index.ts'
import { and, eq, isNull, ne, notLike } from 'drizzle-orm'
import { INVITED_PATTERN } from '../identities.ts'
import { spaceMembers, users } from './schema.ts'

/**
 * Whether the space of the transaction has an open owner other than this
 * account: one who has opened the space, and whose account logged in and is not
 * suspended. The caller holds the lock of the space (`lockSpace`). The row of
 * the owner it finds stays locked, so that no other transaction closes that
 * account before this one ends.
 */
export async function hasOtherOpenOwner(tx: PostgresDb, account: number): Promise<boolean> {
  const owners = await tx.select({ id: users.id })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(and(eq(spaceMembers.role, 'owner'), ne(spaceMembers.userId, account), isNull(spaceMembers.invitedAs), notLike(users.providerId, INVITED_PATTERN), isNull(users.suspensionReason)))
    .limit(1)
    .for('share', { of: users })
  return owners.length > 0
}
