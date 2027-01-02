import type { SQL } from 'drizzle-orm'
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core'
import type { SpaceUsage } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { asc, count, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { MEDIA_STORED_FACTOR } from '../../../shared/spaces/index.ts'
import { ErasedSpaceError, SpaceLimitError } from '../ports.ts'
import { deckDrafts, deckDraftSnapshots, deckMedia, decks, deckVersions, projects, spaceMedia, spaces, TRANSACTION_SPACE } from './schema.ts'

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
  const [space] = await tx.select({ id: spaces.id, purgingAt: spaces.purgingAt, deckLimit: spaces.deckLimit, textLimitBytes: spaces.textLimitBytes, mediaLimitBytes: spaces.mediaLimitBytes })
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
 * {@link SpaceLimitError} when the ones it lacks would take it past its limit,
 * or when its texts have reached theirs. Every insertion into `decks` follows
 * this call, in the same transaction.
 */
export async function reserveDecks(tx: PostgresDb, slugs: string[]): Promise<void> {
  const wanted = new Set(slugs)
  if (wanted.size === 0)
    return
  const { deckLimit, textLimitBytes } = await lockSpace(tx)
  if (deckLimit === null && textLimitBytes === null)
    return
  const held = await tx.select({ slug: decks.slug }).from(decks).where(inArray(decks.slug, [...wanted]))
  if (held.length === wanted.size)
    return
  const [total] = await tx.select({ decks: count() }).from(decks)
  if (deckLimit !== null && total!.decks + wanted.size - held.length > deckLimit)
    throw new SpaceLimitError('decks', deckLimit)
  if (textLimitBytes !== null && await textUsage(tx) >= textLimitBytes)
    throw new SpaceLimitError('texts', textLimitBytes)
}

/** The weight of the versions, the snapshots and the drafts of the space, which PostgreSQL gives without reading them. */
async function textUsage(db: PostgresDb): Promise<number> {
  const weigh = async (table: PgTable, content: PgColumn) => {
    const [total] = await db.select({ bytes: sql`coalesce(sum(octet_length(${content})), 0)`.mapWith(Number) }).from(table)
    return total!.bytes
  }
  return await weigh(deckVersions, deckVersions.raw) + await weigh(deckDraftSnapshots, deckDraftSnapshots.raw) + await weigh(deckDrafts, deckDrafts.ydoc)
}

/**
 * Throws {@link SpaceLimitError}, which cancels the transaction, when the texts
 * it has just added take the space past `factor` times its limit. The
 * transaction holds the lock of the space since before these additions. The
 * update of a draft does not call it: a full space keeps what a person writes.
 */
export async function limitTexts(tx: PostgresDb, factor = 1): Promise<void> {
  const { textLimitBytes } = await lockSpace(tx)
  if (textLimitBytes !== null && await textUsage(tx) > factor * textLimitBytes)
    throw new SpaceLimitError('texts', textLimitBytes)
}

/**
 * Lets the transaction insert the folders of these paths in the space, which
 * holds at most as many folders, trash included, as its limit of decks; throws
 * {@link SpaceLimitError} past it. Every insertion into `projects` that adds one
 * follows this call, in the same transaction.
 */
export async function reserveFolders(tx: PostgresDb, slugs: string[]): Promise<void> {
  const wanted = new Set(slugs)
  if (wanted.size === 0)
    return
  const { deckLimit } = await lockSpace(tx)
  if (deckLimit === null)
    return
  const held = await tx.select({ slug: projects.slug }).from(projects).where(inArray(projects.slug, [...wanted]))
  if (held.length === wanted.size)
    return
  const [total] = await tx.select({ folders: count() }).from(projects)
  if (total!.folders + wanted.size - held.length > deckLimit)
    throw new SpaceLimitError('folders', deckLimit)
}

/** Whether a deck of the space, trash included, cites the image of the row. */
export const CITED = sql<boolean>`exists (select 1 from ${deckMedia} where ${deckMedia.spaceId} = ${spaceMedia.spaceId} and ${deckMedia.mediaName} = ${spaceMedia.mediaName})`

/** Whether the limit of the space counts the image of the row. A text that cites a released image writes `deck_media` alone, so the image counts again. */
const COUNTED = sql<boolean>`(${spaceMedia.releasedAt} is null or ${CITED})`

/** How long the mark of a removal holds: the server deletes the files right after it, and an older mark comes from a run that stopped. */
const REMOVAL_MS = 60 * 60 * 1000

/** Whether no server is deleting the file of the image of the row. */
export function removalStale() {
  return or(isNull(spaceMedia.removingAt), lt(spaceMedia.removingAt, new Date(Date.now() - REMOVAL_MS)))
}

/** The weight of the images that the limit of the space counts, and of the released ones, whose files stay a few days. */
async function mediaUsage(db: PostgresDb): Promise<Pick<SpaceUsage, 'imageBytes' | 'releasedBytes'>> {
  const weigh = (condition: SQL) => sql`coalesce(sum(${spaceMedia.bytes}) filter (where ${condition}), 0)`.mapWith(Number)
  const [total] = await db.select({ imageBytes: weigh(COUNTED), releasedBytes: weigh(sql`not ${COUNTED}`) }).from(spaceMedia)
  return total!
}

/** What the space holds, as its limits count it. */
export async function spaceUsage(db: PostgresDb): Promise<SpaceUsage> {
  const [held] = await db.select({ decks: count() }).from(decks)
  return { decks: held!.decks, textBytes: await textUsage(db), ...await mediaUsage(db) }
}

/**
 * Counts an image among those of the space, once, released or not; throws
 * {@link SpaceLimitError} when it would take them past their limit, or, with the
 * released ones, past `MEDIA_STORED_FACTOR` times that limit: uploads followed by
 * deletions would otherwise fill the storage. Refuses an image whose file the
 * server is deleting, since the deletion could take the new one.
 */
export async function reserveMedia(tx: PostgresDb, mediaName: string, bytes: number): Promise<void> {
  const { mediaLimitBytes } = await lockSpace(tx)
  const [held] = await tx.select({ counted: COUNTED, free: sql<boolean>`${removalStale()}` }).from(spaceMedia).where(eq(spaceMedia.mediaName, mediaName))
  if (held && !held.free)
    throw new Error('The server is deleting this image: it takes it again in an hour')
  if (mediaLimitBytes !== null && !held?.counted) {
    const { imageBytes, releasedBytes } = await mediaUsage(tx)
    if (imageBytes + bytes > mediaLimitBytes)
      throw new SpaceLimitError('media', mediaLimitBytes)
    if (!held && imageBytes + releasedBytes + bytes > MEDIA_STORED_FACTOR * mediaLimitBytes)
      throw new SpaceLimitError('stored-media', MEDIA_STORED_FACTOR * mediaLimitBytes)
  }
  const createdAt = new Date()
  await tx.insert(spaceMedia)
    .values({ mediaName, bytes, createdAt })
    .onConflictDoUpdate({ target: [spaceMedia.spaceId, spaceMedia.mediaName], set: { createdAt, releasedAt: null, removingAt: null } })
}
