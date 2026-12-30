import type { PostgresDb } from './index.ts'
import { asc, count, eq, inArray, sum } from 'drizzle-orm'
import { ErasedSpaceError, SpaceLimitError } from '../ports.ts'
import { decks, spaceMedia, spaces, TRANSACTION_SPACE } from './schema.ts'

/**
 * Locks the row of the space until the transaction ends, and reads its limits:
 * two additions to a space, or two changes of its owners, run one after the
 * other, and the second one reads what the first wrote. No transaction asks for
 * this lock while it holds a row of `decks`, since the additions take the two in
 * the other order. Throws {@link ErasedSpaceError} for a space whose rows are
 * erased: every transaction that adds a row to a space takes this lock, or adds
 * one that names a deck, which the erasure deletes.
 */
export async function lockSpace(tx: PostgresDb) {
  const [space] = await tx.select({ id: spaces.id, purgingAt: spaces.purgingAt, deckLimit: spaces.deckLimit, mediaLimitBytes: spaces.mediaLimitBytes })
    .from(spaces)
    .where(eq(spaces.id, TRANSACTION_SPACE))
    .for('no key update')
  if (space?.purgingAt)
    throw new ErasedSpaceError(space.id)
  return space!
}

/** `lockSpace` for spaces the transaction names, by id, the order in which every transaction takes several of them. */
export async function lockSpaces(tx: PostgresDb, ids: number[]): Promise<void> {
  if (ids.length > 0)
    await tx.select({ id: spaces.id }).from(spaces).where(inArray(spaces.id, ids)).orderBy(asc(spaces.id)).for('no key update')
}

/**
 * Lets the transaction insert the decks of these slugs in the space; throws
 * {@link SpaceLimitError} when the ones it lacks would take it past its limit.
 * Every insertion into `decks` follows this call, in the same transaction.
 */
export async function reserveDecks(tx: PostgresDb, slugs: string[]): Promise<void> {
  const wanted = new Set(slugs)
  if (wanted.size === 0)
    return
  const { deckLimit } = await lockSpace(tx)
  if (deckLimit === null)
    return
  const held = await tx.select({ slug: decks.slug }).from(decks).where(inArray(decks.slug, [...wanted]))
  if (held.length === wanted.size)
    return
  const [total] = await tx.select({ decks: count() }).from(decks)
  if (total!.decks + wanted.size - held.length > deckLimit)
    throw new SpaceLimitError('decks', deckLimit)
}

/** The weight of the images of the space, which its limit holds. */
export async function mediaBytes(db: PostgresDb): Promise<number> {
  const [total] = await db.select({ bytes: sum(spaceMedia.bytes).mapWith(Number) }).from(spaceMedia)
  return total!.bytes ?? 0
}

/** Counts an image among those of the space, once; throws {@link SpaceLimitError} when it would take them past their limit. */
export async function reserveMedia(tx: PostgresDb, mediaName: string, bytes: number): Promise<void> {
  const { mediaLimitBytes } = await lockSpace(tx)
  const held = await tx.select({ name: spaceMedia.mediaName }).from(spaceMedia).where(eq(spaceMedia.mediaName, mediaName))
  if (held.length > 0)
    return
  if (mediaLimitBytes !== null) {
    if (await mediaBytes(tx) + bytes > mediaLimitBytes)
      throw new SpaceLimitError('media', mediaLimitBytes)
  }
  await tx.insert(spaceMedia).values({ mediaName, bytes, createdAt: new Date() })
}
