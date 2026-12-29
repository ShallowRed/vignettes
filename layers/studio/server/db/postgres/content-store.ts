import type { DeckContent } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { prepareDeckWrite, splitFrontmatter } from '@vignettes/core/deck'
import { and, eq, isNull } from 'drizzle-orm'
import { storedAuthor } from '../../../shared/presentations/authors.ts'
import { publicationAccess, readsPublishedText } from '../../../shared/presentations/publication-access.ts'
import { referencedImages } from '../../../shared/storage/media-refs.ts'
import { PublishedVersionChangedError } from '../ports.ts'
import { recordDeckMedia } from './media-index.ts'
import { reserveDecks } from './quota.ts'
import { decks, deckVersions, spaces, TRANSACTION_SPACE } from './schema.ts'

/**
 * PostgreSQL adapters for the content ports. `writer.save` publishes, with the
 * rules `../sqlite/content-store.ts` explains.
 */
export function createDbContent(db: PostgresDb): DeckContent {
  return {
    async publishedVersion(slug) {
      const [row] = await db.select({ id: decks.publishedVersionId }).from(decks).where(eq(decks.slug, slug))
      return row?.id ?? null
    },

    async publishedAt(slug) {
      const [row] = await db.select({ at: deckVersions.publishedAt })
        .from(decks)
        .innerJoin(deckVersions, eq(deckVersions.id, decks.publishedVersionId))
        .where(eq(decks.slug, slug))
      return row?.at ?? null
    },

    source: {
      id: 'db',
      async load(slug) {
        const [row] = await db.select({ raw: deckVersions.raw })
          .from(decks)
          .innerJoin(deckVersions, eq(deckVersions.id, decks.publishedVersionId))
          .where(and(eq(decks.slug, slug), isNull(decks.deletedAt)))
        return row ? { raw: row.raw } : null
      },
    },

    writer: {
      id: 'db',
      isWritable: () => true,
      async save(input) {
        const prepared = prepareDeckWrite(input)
        const meta = splitFrontmatter(prepared.raw).data as Record<string, unknown>
        const now = new Date()

        await db.transaction(async (tx) => {
          const lockDeck = () => tx.select({
            status: decks.status,
            accessPasswordHash: decks.accessPasswordHash,
            project: decks.project,
            managed: decks.managed,
            publishedVersionId: decks.publishedVersionId,
          }).from(decks).where(eq(decks.slug, prepared.slug)).for('update')
          let [current] = await lockDeck()
          if (!current) {
            await reserveDecks(tx, [prepared.slug])
            // Another transaction may have created the deck before this one had the lock.
            ;[current] = await lockDeck()
          }
          if (input.expectedPublishedVersion !== undefined && (current?.publishedVersionId ?? null) !== input.expectedPublishedVersion)
            throw new PublishedVersionChangedError(prepared.slug)
          const [published] = readsPublishedText(current, input)
            ? await tx.select({ raw: deckVersions.raw }).from(deckVersions).where(eq(deckVersions.id, current.publishedVersionId))
            : []
          const [space] = await tx.select({ publishes: spaces.publishes }).from(spaces).where(eq(spaces.id, TRANSACTION_SPACE))
          const accessAxes = publicationAccess(current, prepared.raw, { accessFromText: input.accessFromText, publishedRaw: published?.raw, publishes: space!.publishes })

          const publisher = storedAuthor(input.actor)
          const derived = {
            title: (meta.title as string) || prepared.slug,
            theme: (meta.theme as string) ?? null,
            ...accessAxes,
            managed: true,
            updatedAt: now,
          }
          await tx.insert(decks)
            .values({ slug: prepared.slug, createdAt: now, ...derived })
            .onConflictDoUpdate({ target: [decks.spaceId, decks.slug], set: derived })
          const [version] = await tx.insert(deckVersions)
            .values({
              deckSlug: prepared.slug,
              raw: prepared.raw,
              publishedBy: publisher.login,
              publishedById: publisher.id,
              publishedAt: now,
            })
            .returning({ id: deckVersions.id })
          await tx.update(decks).set({ publishedVersionId: version!.id }).where(eq(decks.slug, prepared.slug))
          await recordDeckMedia(tx, prepared.slug, referencedImages(prepared.raw))
        })

        return { key: `db:${prepared.slug}`, bytes: new TextEncoder().encode(prepared.raw).length }
      },
    },
  }
}
