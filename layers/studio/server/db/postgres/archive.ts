import type { Arrival, ContentArchive } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { joinFolderPath, parentOf } from '@vignettes/core/deck'
import { and, asc, count, eq, inArray, isNull, max } from 'drizzle-orm'
import { storedAuthor } from '../../../shared/presentations/authors.ts'
import { lastFolderSegment } from '../../../shared/projects/folders.ts'
import { referencedImages } from '../../../shared/storage/media-refs.ts'
import { ParentFolderNotLiveError, PublishedVersionChangedError } from '../ports.ts'
import { freeName, isReservedProjectSlug } from '../slugs.ts'
import { recordDeckMedia } from './media-index.ts'
import { aliasRefusal } from './query-errors.ts'
import { limitTexts, lockSpace, mediaUsage, reserveDecks, reserveFolders, textUsage } from './quota.ts'
import { deckAliases, deckDrafts, deckMedia, decks, deckVersions, projects } from './schema.ts'

/** Adds the folders under a free name, after those of the space, and gives the new path of each. */
async function addFolders(tx: PostgresDb, folders: Arrival['folders'], at: Date): Promise<Map<string, string>> {
  const [first] = folders
  if (!first)
    return new Map()
  const held = (await tx.select({ slug: projects.slug }).from(projects)).map(row => row.slug)
  const root = freeName(lastFolderSegment(first.slug), name => isReservedProjectSlug(name) || held.some(slug => slug === name || parentOf(slug) === name))
  const paths = new Map(folders.map(({ slug }) => [slug, slug === first.slug ? root : joinFolderPath(root, lastFolderSegment(slug))]))
  await reserveFolders(tx, [...paths.values()])
  const [last] = await tx.select({ order: max(projects.order) }).from(projects)
  const order = (last?.order ?? -1) + 1
  await tx.insert(projects).values(folders.map(({ slug, ...fields }, index) => ({ ...fields, slug: paths.get(slug)!, order: order + index, createdAt: at, updatedAt: at })))
  return paths
}

/** The images among these that decks of the space cite and that no deck governs: with an origin, one deck would govern them for the others. */
async function imagesWithoutOrigin(tx: PostgresDb, names: string[]): Promise<Set<string>> {
  const cited = await tx.select({ name: deckMedia.mediaName, origin: deckMedia.origin }).from(deckMedia).where(inArray(deckMedia.mediaName, names))
  const governed = new Set(cited.filter(row => row.origin).map(row => row.name))
  return new Set(cited.map(row => row.name).filter(name => !governed.has(name)))
}

/** A free address for each deck: one that no deck of the space answers to, by its slug or an alias, trash included. */
async function freeAddresses(tx: PostgresDb, slugs: string[]): Promise<Map<string, string>> {
  const held = await tx.select({ slug: decks.slug, alias: decks.alias }).from(decks)
  const taken = new Set([...held.flatMap(deck => [deck.slug, deck.alias]), ...(await tx.select({ alias: deckAliases.alias }).from(deckAliases)).map(row => row.alias)])
  const arriving = new Set(slugs)
  return new Map(slugs.map((slug) => {
    const address = freeName(slug, name => taken.has(name) || (name !== slug && arriving.has(name)))
    taken.add(address)
    return [slug, address]
  }))
}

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
      return { decks: held!.decks, textBytes: await textUsage(db), ...await mediaUsage(db) }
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
        if (writes.some(write => write.kind === 'version'))
          await limitTexts(tx)
      })
    },

    async add({ folders, decks: arriving }, { by, at }) {
      const author = storedAuthor(by)
      await db.transaction(async (tx) => {
        await lockSpace(tx)
        const paths = await addFolders(tx, folders, at)
        for (const project of new Set(arriving.map(deck => deck.project))) {
          // The lock keeps the folder out of the trash until the deck is in it.
          if (project !== null && !paths.has(project) && (await tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, project), isNull(projects.deletedAt))).for('share')).length === 0)
            throw new ParentFolderNotLiveError(project)
        }
        const shared = await imagesWithoutOrigin(tx, arriving.flatMap(deck => deck.images))
        const addresses = await freeAddresses(tx, arriving.map(deck => deck.slug))
        await reserveDecks(tx, [...addresses.values()])
        // A family stays in one folder: its name stays with the decks that hold it here.
        const families = new Set((await tx.selectDistinct({ family: decks.family }).from(decks)).map(row => row.family))
        for (const { slug: original, title, theme, family, variantLabel, published, draft, images, project, supersededBy } of arriving) {
          const slug = addresses.get(original)!
          await tx.insert(decks).values({
            slug,
            title,
            theme,
            ...(families.has(family) ? {} : { family, variantLabel }),
            project: project && (paths.get(project) ?? project),
            supersededBy: supersededBy && (addresses.get(supersededBy) ?? null),
            status: 'private',
            managed: true,
            createdAt: at,
            updatedAt: at,
          })
          await recordDeckMedia(tx, slug, images.filter(name => !shared.has(name)), { origin: true })
          await recordDeckMedia(tx, slug, images.filter(name => shared.has(name)))
          if (draft)
            await tx.insert(deckDrafts).values({ deckSlug: slug, ydoc: draft, updatedAt: at })
          if (published === null)
            continue
          const [version] = await tx.insert(deckVersions)
            .values({ deckSlug: slug, raw: published, publishedBy: author.login, publishedById: author.id, publishedAt: at })
            .returning({ id: deckVersions.id })
          await tx.update(decks).set({ publishedVersionId: version!.id }).where(eq(decks.slug, slug))
          await recordDeckMedia(tx, slug, referencedImages(published))
        }
        await limitTexts(tx)
      })
    },
  }
}
