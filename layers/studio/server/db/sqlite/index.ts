import type { InstanceStores, SpaceStores } from '../ports.ts'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { MIGRATION_STEPS, pendingMigrations, refuseJoinedSteps } from '../migration-steps.ts'
import { createAccountStore } from './account-store.ts'
import { createContentArchive } from './archive.ts'
import { createCatalogStore } from './catalog.ts'
import { createCommentStore } from './comment-store.ts'
import { createContentRewrites } from './content-rewrites.ts'
import { createDbContent } from './content-store.ts'
import { createDeckMeta } from './deck-meta.ts'
import { createDbDirectory } from './directory.ts'
import { createDraftStore } from './draft-store.ts'
import { createMediaIndex } from './media-index.ts'
import { createMemberStore } from './member-store.ts'
import { createPermissionStore } from './permission-store.ts'
import { createProjectPermissionStore } from './project-permission-store.ts'
import { createProjectStore } from './project-store.ts'
import { createPurgeStore } from './purge-store.ts'
import * as schema from './schema.ts'
import { createSnapshotStore } from './snapshot-store.ts'
import { createSpaceStore } from './space-store.ts'
import { createTokenStore } from './token-store.ts'
import { createVersionHistory } from './version-history.ts'

export type SqliteDb = ReturnType<typeof drizzle<typeof schema>>

/**
 * The server's connection: creates the file and its folder, writes ahead
 * (concurrent reads during writes) and enforces the foreign keys.
 */
export function openSqlite(path: string): SqliteDb {
  mkdirSync(dirname(path), { recursive: true })
  const sqlite = new Database(path)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  return drizzle(sqlite, { schema })
}

/** A script's connection to an existing file, opened as it is. */
export function openSqliteFile(path: string, { readonly }: { readonly: boolean }): SqliteDb {
  return drizzle(new Database(path, { readonly, fileMustExist: true }), { schema })
}

/** The migrations folder of the repository, from its root. */
export const MIGRATIONS_DIR = 'layers/studio/server/db/sqlite/migrations'

/** The migrations: the repository folder in development, the copy shipped with the output in production. */
const MIGRATION_FOLDERS = [MIGRATIONS_DIR, '.output/server/migrations/sqlite']

function findMigrations(): string {
  const folder = MIGRATION_FOLDERS.map(path => join(process.cwd(), path)).find(existsSync)
  if (!folder)
    throw new Error(`No migrations folder found (looked in ${MIGRATION_FOLDERS.join(' and ')})`)
  return folder
}

/** The foreign keys that name no row: how many, and the first table that holds one. */
function orphanRows(db: SqliteDb): string | undefined {
  const rows = db.$client.pragma('foreign_key_check') as { table: string, parent: string }[]
  return rows.length > 0 ? `foreign keys that name no row (${rows.length}), the first in ${rows[0]!.table}, parent ${rows[0]!.parent}` : undefined
}

/** The creation date of the last migration the database has recorded, if any. */
function lastMigration(db: SqliteDb): number | undefined {
  const recorded = db.$client.prepare(`select 1 from sqlite_master where type = 'table' and name = '__drizzle_migrations'`).get()
  const last = recorded ? db.$client.prepare('select max(created_at) as at from __drizzle_migrations').get() as { at: number | null } : undefined
  return last?.at ?? undefined
}

/** The tags of the migrations that the database lacks. */
export function pendingSqliteMigrations(db: SqliteDb): string[] {
  return pendingMigrations(findMigrations(), lastMigration(db))
}

/**
 * Applies the migrations of `migrationsFolder`. A migration that rebuilds a
 * table drops it while other tables reference it, and drizzle runs the
 * migrations in one transaction, where its `PRAGMA foreign_keys=OFF` has no
 * effect. So the foreign keys are off for the whole run, as the SQLite
 * procedure for a table change prescribes
 * (https://sqlite.org/lang_altertable.html#otheralter). That procedure checks
 * the keys before it commits, and drizzle commits by itself: the keys are
 * checked after the run, and a failed check leaves the migrations recorded.
 */
function applyMigrations(db: SqliteDb, migrationsFolder: string): void {
  const enforced = db.$client.pragma('foreign_keys', { simple: true }) === 1
  db.$client.pragma('foreign_keys = OFF')
  try {
    migrate(db, { migrationsFolder })
  }
  finally {
    if (enforced)
      db.$client.pragma('foreign_keys = ON')
  }
  const left = orphanRows(db)
  if (left)
    throw new Error(`The migrations left ${left}`)
}

/**
 * Applies the pending schema migrations, after checking the keys for the rows
 * already orphaned. On a database that has recorded a migration, the pending
 * ones run first on a copy next to the file, which `VACUUM INTO` writes
 * without changing the database: a migration that fails there, or leaves a
 * foreign key that names no row, leaves the database as it was.
 */
export function migrateSqlite(db: SqliteDb): void {
  const migrationsFolder = findMigrations()
  const orphaned = orphanRows(db)
  if (orphaned)
    throw new Error(`The database holds ${orphaned}, before the migrations`)
  const lastAppliedAt = lastMigration(db)
  if (pendingMigrations(migrationsFolder, lastAppliedAt).length === 0)
    return
  refuseJoinedSteps(migrationsFolder, lastAppliedAt, MIGRATION_STEPS.sqlite)
  if (lastAppliedAt !== undefined && !db.$client.memory) {
    const trial = `${db.$client.name}.migration-trial`
    rmSync(trial, { force: true })
    db.$client.prepare('vacuum into ?').run(trial)
    const copy = drizzle(new Database(trial), { schema })
    try {
      applyMigrations(copy, migrationsFolder)
    }
    catch (error) {
      throw new Error(`The migrations failed on a copy of the database, which stays as it was: ${(error as Error).message}`, { cause: error })
    }
    finally {
      copy.$client.close()
      rmSync(trial, { force: true })
    }
  }
  applyMigrations(db, migrationsFolder)
}

/** The SQLite adapter of the storage ports. */
function createSqliteStores(db: SqliteDb): SpaceStores {
  const directory = createDbDirectory(db)
  return {
    content: createDbContent(db),
    versionHistory: createVersionHistory(db),
    deckMeta: createDeckMeta(db),
    deckDirectory: directory.decks,
    projectDirectory: directory.projects,
    projects: createProjectStore(db),
    deckGrants: createPermissionStore(db),
    projectGrants: createProjectPermissionStore(db),
    members: createMemberStore(db),
    comments: createCommentStore(db),
    drafts: createDraftStore(db),
    snapshots: createSnapshotStore(db),
    mediaIndex: createMediaIndex(db),
    catalog: createCatalogStore(db),
    archive: createContentArchive(db),
    rewrites: createContentRewrites(db),
  }
}

/**
 * The stores of a space. A SQLite database holds a single space, so its
 * stores need no setting.
 */
export function sqliteStoresInSpace(db: SqliteDb, spaceId: number): SpaceStores {
  if (!db.$client.prepare('select 1 from spaces where id = ?').get(spaceId))
    throw new Error(`The SQLite database holds no space ${spaceId}`)
  return createSqliteStores(db)
}

/** The SQLite adapter of the stores of the instance. */
export function createSqliteInstanceStores(db: SqliteDb): InstanceStores {
  return { accounts: createAccountStore(db), tokens: createTokenStore(db), spaces: createSpaceStore(db), purge: createPurgeStore() }
}
