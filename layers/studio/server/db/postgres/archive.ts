import type { PgColumn, PgTable } from 'drizzle-orm/pg-core'
import type { ContentArchive } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { asc, count, eq, sql } from 'drizzle-orm'
import { storedAuthor } from '../../../shared/presentations/authors.ts'
import { referencedImages } from '../../../shared/storage/media-refs.ts'
import { PublishedVersionChangedError } from '../ports.ts'
import { recordDeckMedia } from './media-index.ts'
import { aliasRefusal } from './query-errors.ts'
import { lockSpace, mediaUsage, reserveDecks, reserveFolders } from './quota.ts'
import { deckAliases, deckDrafts, deckDraftSnapshots, decks, deckVersions, projects } from './schema.ts'

/** PostgreSQL adapter for the rows the archive of a space lists and the content scripts exchange. */
export function createContentArchive(db: PostgresDb): ContentArchive {
  return {
    async decks() {
      const rows = await db.select({
        slug: decks.slug,
        title: decks.title,
        status: decks.status,
        lifecycle: decks.lifecycle,
        project: decks.project,
        theme: decks.theme,
        alias: decks.alias,
        frozenBundle: decks.frozenBundle,
        accessPasswordHash: decks.accessPasswordHash,
        family: decks.family,
        variantLabel: decks.variantLabel,
        supersededBy: decks.supersededBy,
        managed: decks.managed,
        deletedAt: decks.deletedAt,
        raw: deckVersions.raw,
        publishedVersionId: decks.publishedVersionId,
      })
        .from(decks)
        .leftJoin(deckVersions, eq(deckVersions.id, decks.publishedVersionId))
        .orderBy(asc(decks.slug))
      return rows.map(({ deletedAt, ...row }) => ({ ...row, trashed: deletedAt !== null }))
    },

    async list() {
      const rows = await db.select({ slug: decks.slug, publishedVersionId: decks.publishedVersionId, deletedAt: decks.deletedAt }).from(decks).orderBy(asc(decks.slug))
      return rows.map(({ deletedAt, ...row }) => ({ ...row, trashed: deletedAt !== null }))
    },

    async projects() {
      const rows = await db.select({ slug: projects.slug, title: projects.title, order: projects.order, color: projects.color, deletedAt: projects.deletedAt })
        .from(projects)
        .orderBy(asc(projects.order), asc(projects.slug))
      return rows.map(({ deletedAt, ...row }) => ({ ...row, trashed: deletedAt !== null }))
    },

    async aliases() {
      return db.select({ alias: deckAliases.alias, slug: deckAliases.deckSlug }).from(deckAliases).orderBy(asc(deckAliases.alias))
    },

    async usage() {
      const [held] = await db.select({ decks: count() }).from(decks)
      const weigh = async (table: PgTable, content: PgColumn) => {
        const [total] = await db.select({ bytes: sql`coalesce(sum(octet_length(${content})), 0)`.mapWith(Number) }).from(table)
        return total!.bytes
      }
      const textBytes = await weigh(deckVersions, deckVersions.raw) + await weigh(deckDraftSnapshots, deckDraftSnapshots.raw) + await weigh(deckDrafts, deckDrafts.ydoc)
      return { decks: held!.decks, textBytes, ...await mediaUsage(db) }
    },

    async apply(writes, { by, at }) {
      const author = storedAuthor(by)
      await db.transaction(async (tx) => {
        await lockSpace(tx)
        await reserveFolders(tx, writes.flatMap(write => write.kind === 'project' ? [write.project.slug] : []))
        await reserveDecks(tx, writes.flatMap(write => write.kind === 'deck' ? [write.slug] : []))
        for (const write of writes) {
          if (write.kind === 'project') {
            const { slug, ...fields } = write.project
            await tx.insert(projects)
              .values({ slug, ...fields, createdAt: at, updatedAt: at })
              .onConflictDoUpdate({ target: [projects.spaceId, projects.slug], set: { ...fields, updatedAt: at } })
          }
          else if (write.kind === 'deck') {
            const set = { ...write.axes, managed: true, updatedAt: at }
            await tx.insert(decks)
              .values({ slug: write.slug, title: write.axes.title ?? write.slug, createdAt: at, ...set })
              .onConflictDoUpdate({ target: [decks.spaceId, decks.slug], set })
              .catch((error) => {
                throw aliasRefusal(error)
              })
          }
          else if (write.kind === 'version') {
            if (write.replaces !== undefined) {
              const [current] = await tx.select({ id: decks.publishedVersionId }).from(decks).where(eq(decks.slug, write.slug)).for('update')
              if ((current?.id ?? null) !== write.replaces)
                throw new PublishedVersionChangedError(write.slug)
            }
            const [version] = await tx.insert(deckVersions)
              .values({ deckSlug: write.slug, raw: write.raw, publishedBy: author.login, publishedById: author.id, publishedAt: at })
              .returning({ id: deckVersions.id })
            await tx.update(decks).set({ publishedVersionId: version!.id, updatedAt: at }).where(eq(decks.slug, write.slug))
            await recordDeckMedia(tx, write.slug, referencedImages(write.raw))
          }
          else {
            await tx.insert(deckAliases).values({ alias: write.alias, deckSlug: write.slug }).onConflictDoNothing({ target: [deckAliases.spaceId, deckAliases.alias] })
          }
        }
      })
    },
  }
}
