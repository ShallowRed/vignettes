import type { TakenImages } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { mediaNamesIn } from '@vignettes/core/media'
import { and, asc, eq, inArray, isNotNull, isNull, lt, ne, not, sql } from 'drizzle-orm'
import { yDocUpdateToMarkdown } from '../../../shared/collab/ydoc.ts'
import { FIRST_SPACE } from '../../../shared/spaces/index.ts'
import { drizzleSpaceTransaction } from './index.ts'
import { recordDeckMedia } from './media-index.ts'
import { namesMissingRow } from './query-errors.ts'
import { CITED, lockSpace, removalStale } from './quota.ts'
import { deckDrafts, deckDraftSnapshots, deckVersions, spaceMedia, TRANSACTION_SPACE } from './schema.ts'
import { readOpenSpaces } from './space-store.ts'

/** The most images one removal takes: a request of S3 deletes 1,000 objects at most. */
const IMAGES_PER_REMOVAL = 1000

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

/** `PurgeStore.releaseUnused`. */
export async function releaseUnused(db: PostgresDb, space: number, uploadedBefore: Date): Promise<void> {
  await drizzleSpaceTransaction(db)(space, async (tx) => {
    await lockSpace(tx)
    await tx.update(spaceMedia).set({ releasedAt: new Date() }).where(and(isNull(spaceMedia.releasedAt), lt(spaceMedia.createdAt, uploadedBefore), not(CITED)))
    await tx.update(spaceMedia).set({ releasedAt: null, removingAt: null }).where(and(isNotNull(spaceMedia.releasedAt), removalStale(), CITED))
  })
}

/** The decks whose versions, snapshots or draft hold one of these names, which `deck_media` may lack: a room saves a draft before its images. */
async function readCitations(db: PostgresDb, space: number, names: Set<string>): Promise<Map<string, string[]>> {
  const cited = new Map<string, string[]>()
  const cite = (slug: string, found: string[]) => {
    if (found.length > 0)
      cited.set(slug, [...cited.get(slug) ?? [], ...found])
  }
  const byDigest = new Map([...names].map(name => [name.slice(0, name.lastIndexOf('.')), name]))
  for (const table of [deckVersions, deckDraftSnapshots]) {
    const rows = await drizzleSpaceTransaction(db)(space, tx => tx.selectDistinct({ slug: table.deckSlug, digest: sql<string>`digests.found[1]` })
      .from(table)
      .innerJoin(sql`lateral regexp_matches(${table.raw}, '([0-9a-f]{32})[.]', 'g') as digests(found)`, sql`digests.found[1] in ${[...byDigest.keys()]}`))
    for (const { slug, digest } of rows)
      cite(slug, [byDigest.get(digest)!])
  }
  const drafts = await drizzleSpaceTransaction(db)(space, tx => tx.select({ slug: deckDrafts.deckSlug }).from(deckDrafts))
  for (const { slug } of drafts) {
    const [draft] = await drizzleSpaceTransaction(db)(space, tx => tx.select({ ydoc: deckDrafts.ydoc }).from(deckDrafts).where(eq(deckDrafts.deckSlug, slug)))
    if (draft)
      cite(slug, [...mediaNamesIn(yDocUpdateToMarkdown(draft.ydoc))].filter(name => names.has(name)))
  }
  return cited
}

/** `PurgeStore.takeReleased`. */
export async function takeReleased(db: PostgresDb, space: number, releasedBefore: Date): Promise<TakenImages | null> {
  const inSpace = drizzleSpaceTransaction(db)
  const due = () => and(lt(spaceMedia.releasedAt, releasedBefore), removalStale(), not(CITED))
  const candidates = await inSpace(space, tx => tx.select({ name: spaceMedia.mediaName }).from(spaceMedia).where(due()).orderBy(asc(spaceMedia.releasedAt), asc(spaceMedia.mediaName)).limit(IMAGES_PER_REMOVAL))
  if (candidates.length === 0)
    return null
  const names = new Set(candidates.map(({ name }) => name))
  for (const [slug, cited] of await readCitations(db, space, names)) {
    try {
      await inSpace(space, tx => recordDeckMedia(tx, slug, cited))
    }
    catch (error) {
      // The deck was deleted since: the next run reads the image again.
      if (!namesMissingRow(error))
        throw error
      cited.forEach(name => names.delete(name))
    }
  }
  return await inSpace(space, async (tx) => {
    await lockSpace(tx)
    if (names.size === 0 || (await readOpenSpaces(tx, space)).length === 0)
      return null
    const takenAt = new Date()
    const images = await tx.update(spaceMedia).set({ removingAt: takenAt }).where(and(inArray(spaceMedia.mediaName, [...names]), due())).returning({ name: spaceMedia.mediaName, bytes: spaceMedia.bytes })
    return images.length > 0 ? { takenAt, images } : null
  })
}

/** `PurgeStore.imagesRemoved`. */
export async function forgetRemoved(db: PostgresDb, space: number, takenAt: Date): Promise<void> {
  await drizzleSpaceTransaction(db)(space, async (tx) => {
    await lockSpace(tx)
    await tx.delete(spaceMedia).where(eq(spaceMedia.removingAt, takenAt))
  })
}
