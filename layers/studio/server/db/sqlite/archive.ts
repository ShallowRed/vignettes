import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core'
import type { ContentArchive } from '../ports.ts'
import { asc, count, eq, sql } from 'drizzle-orm'
import { storedAuthor } from '../../../shared/presentations/authors.ts'
import { referencedImages } from '../../../shared/storage/media-refs.ts'
import { PublishedVersionChangedError } from '../ports.ts'
import { aliasRefusal } from './alias-refusal.ts'
import { recordDeckMedia } from './media-index.ts'
import { deckAliases, deckDrafts, deckDraftSnapshots, decks, deckVersions, projects, spaceMedia } from './schema.ts'

type Db = BetterSQLite3Database<Record<string, unknown>>

/** SQLite adapter for the rows the archive of a space lists and the content scripts exchange. */
export function createContentArchive(db: Db): ContentArchive {
  return {
    async decks() {
      return db.select({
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
        .all()
        .map(({ deletedAt, ...row }) => ({ ...row, trashed: deletedAt !== null }))
    },

    async list() {
      return db.select({ slug: decks.slug, publishedVersionId: decks.publishedVersionId, deletedAt: decks.deletedAt })
        .from(decks)
        .orderBy(asc(decks.slug))
        .all()
        .map(({ deletedAt, ...row }) => ({ ...row, trashed: deletedAt !== null }))
    },

    async projects() {
      return db.select({ slug: projects.slug, title: projects.title, order: projects.order, color: projects.color, deletedAt: projects.deletedAt })
        .from(projects)
        .orderBy(asc(projects.order), asc(projects.slug))
        .all()
        .map(({ deletedAt, ...row }) => ({ ...row, trashed: deletedAt !== null }))
    },

    async aliases() {
      return db.select({ alias: deckAliases.alias, slug: deckAliases.deckSlug }).from(deckAliases).orderBy(asc(deckAliases.alias)).all()
    },

    async usage() {
      // SQLite counts the characters of a text, and the bytes of a blob.
      const weigh = (table: SQLiteTable, content: SQLiteColumn) => db.select({ bytes: sql`coalesce(sum(length(cast(${content} as blob))), 0)`.mapWith(Number) }).from(table).get()!.bytes
      return {
        decks: db.select({ decks: count() }).from(decks).get()!.decks,
        textBytes: weigh(deckVersions, deckVersions.raw) + weigh(deckDraftSnapshots, deckDraftSnapshots.raw) + weigh(deckDrafts, deckDrafts.ydoc),
        imageBytes: db.select({ bytes: sql`coalesce(sum(${spaceMedia.bytes}), 0)`.mapWith(Number) }).from(spaceMedia).get()!.bytes,
        // The first space, the only one of a SQLite database, releases no image.
        releasedBytes: 0,
      }
    },

    async apply(writes, { by, at }) {
      const author = storedAuthor(by)
      db.transaction((tx) => {
        for (const write of writes) {
          if (write.kind === 'project') {
            const { slug, ...fields } = write.project
            tx.insert(projects)
              .values({ slug, ...fields, createdAt: at, updatedAt: at })
              .onConflictDoUpdate({ target: [projects.spaceId, projects.slug], set: { ...fields, updatedAt: at } })
              .run()
          }
          else if (write.kind === 'deck') {
            const set = { ...write.axes, managed: true, updatedAt: at }
            try {
              tx.insert(decks)
                .values({ slug: write.slug, title: write.axes.title ?? write.slug, createdAt: at, ...set })
                .onConflictDoUpdate({ target: [decks.spaceId, decks.slug], set })
                .run()
            }
            catch (error) {
              throw aliasRefusal(error)
            }
          }
          else if (write.kind === 'version') {
            if (write.replaces !== undefined) {
              const current = tx.select({ id: decks.publishedVersionId }).from(decks).where(eq(decks.slug, write.slug)).get()
              if ((current?.id ?? null) !== write.replaces)
                throw new PublishedVersionChangedError(write.slug)
            }
            const version = tx.insert(deckVersions)
              .values({ deckSlug: write.slug, raw: write.raw, publishedBy: author.login, publishedById: author.id, publishedAt: at })
              .returning({ id: deckVersions.id })
              .get()!
            tx.update(decks).set({ publishedVersionId: version.id, updatedAt: at }).where(eq(decks.slug, write.slug)).run()
            recordDeckMedia(tx, write.slug, referencedImages(write.raw))
          }
          else {
            tx.insert(deckAliases).values({ alias: write.alias, deckSlug: write.slug }).onConflictDoNothing({ target: [deckAliases.spaceId, deckAliases.alias] }).run()
          }
        }
      })
    },

    async add() {
      throw new Error('A SQLite database holds a single space')
    },
  }
}
