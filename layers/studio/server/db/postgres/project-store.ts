import type { ProjectStore } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { joinFolderPath, parentOf } from '@vignettes/core/deck'
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { folderFromRow, isInSubtree, renamedSubfolderPath } from '../../../shared/projects/folders.ts'
import { ParentFolderNotLiveError } from '../ports.ts'
import { freeProjectSlug } from '../slugs.ts'
import { purgeDeckRows } from './deck-meta.ts'
import { lockSpace, reserveFolders } from './quota.ts'
import { decks, projectPermissions, projects } from './schema.ts'

type ProjectRow = typeof projects.$inferSelect

/** The subfolder paths of a folder, trashed ones included. Read in TypeScript: a slug may hold `_`, which `LIKE` reads as a wildcard. */
async function childrenOf(db: PostgresDb, path: string): Promise<string[]> {
  return (await db.select({ slug: projects.slug }).from(projects)).map(row => row.slug).filter(slug => parentOf(slug) === path)
}

async function subtreeOf(db: PostgresDb, path: string): Promise<string[]> {
  return [path, ...await childrenOf(db, path)]
}

/** The paths that file the decks of a folder: its subtree, and the subfolder paths that decks name without a folder row. */
async function deckPathsOf(db: PostgresDb, path: string): Promise<string[]> {
  const named = (await db.selectDistinct({ project: decks.project }).from(decks)).map(row => row.project).filter((p): p is string => !!p)
  return [...new Set([...await subtreeOf(db, path), ...named])].filter(p => isInSubtree(p, path))
}

/** `create`, `softDelete` and `restore` take this lock: a subfolder is never created or restored under a folder trashed meanwhile. */
async function lockProjects(tx: PostgresDb): Promise<void> {
  await tx.execute(sql`lock table ${projects} in share row exclusive mode`)
}

/** Checked after `lockProjects`, in the transaction that writes under the parent. */
async function assertParentLive(tx: PostgresDb, parent: string | null | undefined): Promise<void> {
  if (parent && (await tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, parent), isNull(projects.deletedAt)))).length === 0)
    throw new ParentFolderNotLiveError(parent)
}

/**
 * PostgreSQL adapter for the project lifecycle writes. A project owns its
 * subfolders and the decks of each: rename, trash, restore and purge cascade to
 * the subtree in the same transaction.
 */
export function createProjectStore(db: PostgresDb): ProjectStore {
  return {
    async create({ title, color, icon, parent, slug: wanted }) {
      const now = new Date()
      const row = await db.transaction(async (tx) => {
        await lockSpace(tx)
        // Two creations with one title under one parent wait for each other, so they get two paths.
        await lockProjects(tx)
        await assertParentLive(tx, parent)
        // An explicit slug is caller-validated (shape + uniqueness → 409 upstream).
        // Every row counts, trashed ones included: the path is the primary key.
        const segment = wanted ?? freeProjectSlug(title, parent, new Set((await tx.select({ slug: projects.slug }).from(projects)).map(r => r.slug)))
        const slug = joinFolderPath(parent, segment)
        await reserveFolders(tx, [slug])
        const [max] = await tx.select({ m: sql<number>`coalesce(max(${projects.order}), -1)` }).from(projects)
        const [inserted] = await tx.insert(projects)
          .values({ slug, title: title.trim(), order: Number(max?.m ?? -1) + 1, color: color ?? null, icon: icon ?? null, createdAt: now, updatedAt: now })
          .returning()
        return inserted!
      })
      return folderFromRow(row)
    },

    async slugExists(slug) {
      return (await db.select({ slug: projects.slug }).from(projects).where(eq(projects.slug, slug))).length > 0
    },

    async isLive(slug) {
      return (await db.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, slug), isNull(projects.deletedAt)))).length > 0
    },

    async children(slug) {
      return childrenOf(db, slug)
    },

    async rename(oldSlug, newSlug) {
      return db.transaction(async (tx) => {
        await lockSpace(tx)
        const [current] = await tx.select().from(projects).where(eq(projects.slug, oldSlug))
        if (!current)
          return null
        // FK-safe order: insert the new row, rewrite the subfolders in place (no
        // key references them), repoint the decks and grants, drop the old row.
        const now = new Date()
        const deckPaths = (await deckPathsOf(tx, oldSlug)).filter(p => p !== oldSlug)
        const [row] = await tx.insert(projects).values({ ...current, slug: newSlug, updatedAt: now }).returning()
        for (const child of await childrenOf(tx, oldSlug))
          await tx.update(projects).set({ slug: renamedSubfolderPath(child, newSlug), updatedAt: now }).where(eq(projects.slug, child))
        for (const path of deckPaths)
          await tx.update(decks).set({ project: renamedSubfolderPath(path, newSlug) }).where(eq(decks.project, path))
        await tx.update(projectPermissions).set({ projectSlug: newSlug }).where(eq(projectPermissions.projectSlug, oldSlug))
        await tx.update(decks).set({ project: newSlug }).where(eq(decks.project, oldSlug))
        await tx.delete(projects).where(eq(projects.slug, oldSlug))
        return folderFromRow(row!)
      })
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
      const [row] = await db.update(projects).set(set).where(eq(projects.slug, slug)).returning()
      return row ? folderFromRow(row) : null
    },

    async liveDeckSlugs(slug) {
      return (await db.select({ slug: decks.slug }).from(decks).where(and(inArray(decks.project, await deckPathsOf(db, slug)), isNull(decks.deletedAt))).orderBy(asc(decks.slug))).map(r => r.slug)
    },

    async deckSlugs(slug) {
      return (await db.select({ slug: decks.slug }).from(decks).where(inArray(decks.project, await deckPathsOf(db, slug))).orderBy(asc(decks.slug))).map(r => r.slug)
    },

    async softDelete(slug) {
      const now = new Date()
      return db.transaction(async (tx) => {
        await lockProjects(tx)
        const [live] = await tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, slug), isNull(projects.deletedAt)))
        if (!live)
          return false
        await tx.update(projects).set({ deletedAt: now }).where(and(inArray(projects.slug, await subtreeOf(tx, slug)), isNull(projects.deletedAt)))
        await tx.update(decks).set({ deletedAt: now }).where(and(inArray(decks.project, await deckPathsOf(tx, slug)), isNull(decks.deletedAt)))
        return true
      })
    },

    async restore(slug) {
      return db.transaction(async (tx) => {
        await lockProjects(tx)
        const [trashed] = await tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, slug), isNotNull(projects.deletedAt)))
        if (!trashed)
          return false
        await assertParentLive(tx, parentOf(slug))
        await tx.update(projects).set({ deletedAt: null }).where(and(inArray(projects.slug, await subtreeOf(tx, slug)), isNotNull(projects.deletedAt)))
        await tx.update(decks).set({ deletedAt: null }).where(and(inArray(decks.project, await deckPathsOf(tx, slug)), isNotNull(decks.deletedAt)))
        return true
      })
    },

    async listTrashed() {
      const rows = await db.select().from(projects).where(isNotNull(projects.deletedAt)).orderBy(asc(projects.order), asc(projects.title))
      return rows.map(row => ({ ...folderFromRow(row), deletedAt: row.deletedAt! }))
    },

    async purge(slug) {
      return db.transaction(async (tx) => {
        await lockSpace(tx)
        const [row] = await tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, slug), isNotNull(projects.deletedAt)))
        if (!row)
          return false
        const subtree = await subtreeOf(tx, slug)
        const parent = parentOf(slug)
        const [liveParent] = parent ? await tx.select({ slug: projects.slug }).from(projects).where(and(eq(projects.slug, parent), isNull(projects.deletedAt))) : []
        const deckPaths = await deckPathsOf(tx, slug)
        await tx.update(decks).set({ project: liveParent ? parent : null }).where(and(inArray(decks.project, deckPaths), isNull(decks.deletedAt)))
        for (const deck of await tx.select({ slug: decks.slug }).from(decks).where(inArray(decks.project, deckPaths)))
          await purgeDeckRows(tx, deck.slug)
        await tx.delete(projectPermissions).where(inArray(projectPermissions.projectSlug, subtree))
        await tx.delete(projects).where(inArray(projects.slug, subtree))
        return true
      })
    },
  }
}
