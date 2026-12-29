import type { PostgresDb } from './index.ts'
import { and, inArray, ne, not } from 'drizzle-orm'
import { FIRST_SPACE } from '../../../shared/spaces/index.ts'
import { CITED } from './quota.ts'
import { spaceMedia, TRANSACTION_SPACE } from './schema.ts'

/**
 * Gives back the room of these images that no deck cites, in the transaction
 * that deletes a deck, under `lockSpace`. Their files stay `MEDIA_KEPT_DAYS`
 * longer, counted from the last deletion. The first space has no limit.
 */
export async function releaseMedia(tx: PostgresDb, names: string[]): Promise<void> {
  if (names.length === 0)
    return
  await tx.update(spaceMedia)
    .set({ releasedAt: new Date() })
    .where(and(inArray(spaceMedia.mediaName, names), ne(TRANSACTION_SPACE, FIRST_SPACE), not(CITED)))
}
