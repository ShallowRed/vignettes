import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type { ProjectStore } from '../ports.ts'
import { joinFolderPath, parentOf } from '@vignettes/core/deck'
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { folderFromRow, isInSubtree, renamedSubfolderPath } from '../../../shared/projects/folders.ts'
import { ParentFolderNotLiveError } from '../ports.ts'
import { freeProjectSlug } from '../slugs.ts'
import { purgeDeckRows } from './deck-meta.ts'
import { decks, projectPermissions, projects } from './schema.ts'

type Db = BetterSQLite3Database<Record<string, unknown>>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type ProjectRow = typeof projects.$inferSelect

/** The subfolder paths of a folder, trashed ones included. Read in TypeScript: a slug may hold `_`, which `LIKE` reads as a wildcard. */
function childrenOf(db: Db | Tx, path: string): string[] {
  return db.select({ slug: projects.slug }).from(projects).all().map(row => row.slug).filter(slug => parentOf(slug) === path)
}

function subtreeOf(db: Db | Tx, path: string): string[] {
  return [path, ...childrenOf(db, path)]
}

/** The paths that file the decks of a folder: its subtree, and the subfolder paths that decks name without a folder row. */
function deckPathsOf(db: Db | Tx, path: string): string[] {
  const named = db.selectDistinct({ project: decks.project }).from(decks).all().map(row => row.project).filter((p): p is string => !!p)
  return [...new Set([...subtreeOf(db, path), ...named])].filter(p => isInSubtree(p, path))
}

/** Checked in the transaction that writes under the parent, so a trash of the parent cannot come in between. */
function assertParentLive(tx: Tx, parent: string | null | undefined): void {
  if (parent && !tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, parent), isNull(projects.deletedAt))).get())
    throw new ParentFolderNotLiveError(parent)
}

/**
 * Project lifecycle writes (create / rename / trash / restore / purge). The read
 * side stays in `directory.ts` (`ProjectDirectory`, which filters trashed rows).
 * Deleting a project is a soft cascade: the project, its subfolders and their
 * live decks go to the trash together and restore together; purge is the
 * permanent "empty the trash".
 *
 * INVARIANT: a project owns its subfolders and the decks of each. Rename, trash,
 * restore and purge must each cascade to the subtree (the folder, its
 * subfolders, trashed ones included, and `decks` of each) in the same
 * transaction, so a folder and its subtree are never split across states. A new
 * deck-owned child table has to be added to all of them.
 */
export function createProjectStore(db: Db): ProjectStore {
  return {
    async create({ title, color, icon, parent, slug: wanted }) {
      const now = new Date()
      // One transaction, so two creations with one title under one parent get two paths.
      const row = db.transaction((tx) => {
        assertParentLive(tx, parent)
        // An explicit slug is caller-validated (shape + uniqueness → 409 upstream).
        // Every row counts, trashed ones included: the path is the primary key.
        const segment = wanted ?? freeProjectSlug(title, parent, new Set(tx.select({ slug: projects.slug }).from(projects).all().map(row => row.slug)))
        const slug = joinFolderPath(parent, segment)
        const max = tx.select({ m: sql<number>`coalesce(max(${projects.order}), -1)` }).from(projects).get()?.m ?? -1
        return tx.insert(projects)
          .values({ slug, title: title.trim(), order: max + 1, color: color ?? null, icon: icon ?? null, createdAt: now, updatedAt: now })
          .returning()
          .get()!
      })
      return folderFromRow(row)
    },

    async slugExists(slug) {
      return !!db.select({ slug: projects.slug }).from(projects).where(eq(projects.slug, slug)).get()
    },

    async isLive(slug) {
      return !!db.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, slug), isNull(projects.deletedAt))).get()
    },

    async children(slug) {
      return childrenOf(db, slug)
    },

    async rename(oldSlug, newSlug) {
      const current = db.select().from(projects).where(eq(projects.slug, oldSlug)).get()
      if (!current)
        return null
      // FK-safe order: insert the new row, rewrite the subfolders in place (no
      // key references them), repoint the decks and grants, drop the old row.
      db.transaction((tx) => {
        const now = new Date()
        const deckPaths = deckPathsOf(tx, oldSlug).filter(p => p !== oldSlug)
        tx.insert(projects).values({ ...current, slug: newSlug, updatedAt: now }).run()
        for (const child of childrenOf(tx, oldSlug))
          tx.update(projects).set({ slug: renamedSubfolderPath(child, newSlug), updatedAt: now }).where(eq(projects.slug, child)).run()
        for (const path of deckPaths)
          tx.update(decks).set({ project: renamedSubfolderPath(path, newSlug) }).where(eq(decks.project, path)).run()
        tx.update(projectPermissions).set({ projectSlug: newSlug }).where(eq(projectPermissions.projectSlug, oldSlug)).run()
        tx.update(decks).set({ project: newSlug }).where(eq(decks.project, oldSlug)).run()
        tx.delete(projects).where(eq(projects.slug, oldSlug)).run()
      })
      const row = db.select().from(projects).where(eq(projects.slug, newSlug)).get()
      return row ? folderFromRow(row) : null
    },

    async update(slug, patch) {
      const set: Partial<ProjectRow> = { updatedAt: new Date() }
      if (patch.title !== undefined)
        set.title = patch.title.trim()
      if (patch.color !== undefined)
        set.color = patch.color
      if (patch.icon !== undefined)
        set.icon = patch.icon
      if (patch.order !== undefined)
        set.order = patch.order
      const row = db.update(projects).set(set).where(eq(projects.slug, slug)).returning().get()
      return row ? folderFromRow(row) : null
    },

    async liveDeckSlugs(slug) {
      return db.select({ slug: decks.slug }).from(decks).where(and(inArray(decks.project, deckPathsOf(db, slug)), isNull(decks.deletedAt))).orderBy(asc(decks.slug)).all().map(r => r.slug)
    },

    async deckSlugs(slug) {
      return db.select({ slug: decks.slug }).from(decks).where(inArray(decks.project, deckPathsOf(db, slug))).orderBy(asc(decks.slug)).all().map(r => r.slug)
    },

    async softDelete(slug) {
      const now = new Date()
      return db.transaction((tx) => {
        if (!tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, slug), isNull(projects.deletedAt))).get())
          return false
        tx.update(projects).set({ deletedAt: now }).where(and(inArray(projects.slug, subtreeOf(tx, slug)), isNull(projects.deletedAt))).run()
        tx.update(decks).set({ deletedAt: now }).where(and(inArray(decks.project, deckPathsOf(tx, slug)), isNull(decks.deletedAt))).run()
        return true
      })
    },

    async restore(slug) {
      return db.transaction((tx) => {
        if (!tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, slug), isNotNull(projects.deletedAt))).get())
          return false
        assertParentLive(tx, parentOf(slug))
        tx.update(projects).set({ deletedAt: null }).where(and(inArray(projects.slug, subtreeOf(tx, slug)), isNotNull(projects.deletedAt))).run()
        tx.update(decks).set({ deletedAt: null }).where(and(inArray(decks.project, deckPathsOf(tx, slug)), isNotNull(decks.deletedAt))).run()
        return true
      })
    },

    async listTrashed() {
      return db.select().from(projects).where(isNotNull(projects.deletedAt)).orderBy(asc(projects.order), asc(projects.title)).all().map(row => ({ ...folderFromRow(row), deletedAt: row.deletedAt! }))
    },

    async purge(slug) {
      return db.transaction((tx) => {
        if (!tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, slug), isNotNull(projects.deletedAt))).get())
          return false
        const subtree = subtreeOf(tx, slug)
        const parent = parentOf(slug)
        const shelter = parent && tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, parent), isNull(projects.deletedAt))).get() ? parent : null
        const deckPaths = deckPathsOf(tx, slug)
        tx.update(decks).set({ project: shelter }).where(and(inArray(decks.project, deckPaths), isNull(decks.deletedAt))).run()
        for (const deck of tx.select({ slug: decks.slug }).from(decks).where(inArray(decks.project, deckPaths)).all())
          purgeDeckRows(tx, deck.slug)
        tx.delete(projectPermissions).where(inArray(projectPermissions.projectSlug, subtree)).run()
        tx.delete(projects).where(inArray(projects.slug, subtree)).run()
        return true
      })
    },
  }
}
