import type { DatabaseConfig } from './config.ts'
import type { InstanceStores, SpaceStores } from './ports.ts'
import type { PostgresConnection } from './postgres/index.ts'
import type { SqliteDb } from './sqlite/index.ts'
import { existsSync } from 'node:fs'
import { FIRST_SPACE } from '../../shared/spaces/index.ts'
import { DEFAULT_SQLITE_PATH } from './config.ts'
import { runDataMigrations } from './data-migrations.ts'
import { ErasedSpaceError } from './ports.ts'
import { connectPostgres, openPglite } from './postgres/index.ts'
import { createSqliteInstanceStores, migrateSqlite, openSqlite, openSqliteFile, pendingSqliteMigrations, sqliteStoresInSpace } from './sqlite/index.ts'

/**
 * Opens the database the configuration names and its stores, for the server
 * (`databaseReady()` in `server/utils/db.ts`) and for the scripts. The scripts
 * run this module and the adapters with Node, so these files name the modules
 * they import by relative path, with their extension.
 */

export interface Database {
  /** The stores of a space; throws without the id of a space. */
  inSpace: (spaceId: number) => SpaceStores
  instance: InstanceStores
  /** The tables of a space without forced row security, on PostgreSQL. */
  unforcedTables: () => Promise<string[]>
  /** Applies the pending schema migrations; on PostgreSQL, refuses a role that escapes the row security. */
  migrateSchema: () => Promise<void>
  /** The tags of the schema migrations of this version that the database lacks. */
  pendingMigrations: () => Promise<string[]>
  /** Runs the data migrations not applied yet in each space, once the schema is current. */
  migrateData: () => Promise<void>
  close: () => Promise<void>
}

type Adapter = Omit<Database, 'migrateData'> & {
  /** Runs `work` alone among the processes that open this database. */
  exclusive: <T>(work: () => Promise<T>) => Promise<T>
}

function database(adapter: Adapter): Database {
  const opened = new Map<number, SpaceStores>()
  const inSpace = (spaceId: number) => {
    if (!Number.isInteger(spaceId) || spaceId < 1)
      throw new Error(`The stores of a space need the id of a space, and received ${spaceId}`)
    let stores = opened.get(spaceId)
    if (!stores)
      opened.set(spaceId, stores = adapter.inSpace(spaceId))
    return stores
  }
  return {
    inSpace,
    instance: adapter.instance,
    unforcedTables: adapter.unforcedTables,
    migrateSchema: adapter.migrateSchema,
    pendingMigrations: adapter.pendingMigrations,
    migrateData: () => adapter.exclusive(async () => {
      for (const space of await adapter.instance.spaces.list()) {
        await runDataMigrations(inSpace(space.id).rewrites).catch((error: unknown) => {
          // Another container of the instance erased the space since the list.
          if (!(error instanceof ErasedSpaceError))
            throw error
        })
      }
    }),
    close: adapter.close,
  }
}

function sqliteDatabase(db: SqliteDb): Database {
  return database({
    inSpace: spaceId => sqliteStoresInSpace(db, spaceId),
    instance: createSqliteInstanceStores(db),
    unforcedTables: async () => [],
    async migrateSchema() {
      migrateSqlite(db)
    },
    pendingMigrations: async () => pendingSqliteMigrations(db),
    exclusive: work => work(),
    async close() {
      db.$client.close()
    },
  })
}

function postgresDatabase(connection: PostgresConnection): Database {
  return database({
    inSpace: connection.inSpace,
    instance: connection.instance,
    unforcedTables: connection.unforcedTables,
    migrateSchema: () => connection.exclusive(connection.migrate),
    pendingMigrations: connection.pendingMigrations,
    exclusive: connection.exclusive,
    close: connection.close,
  })
}

/**
 * The stores of the first space, where the content scripts work, as the content
 * token does.
 */
export function firstSpace(database: Database): SpaceStores {
  return database.inSpace(FIRST_SPACE)
}

/**
 * The id of the single space of the database, which the server checks at boot;
 * throws when the database holds another number of spaces.
 */
export async function singleSpace(database: Database): Promise<number> {
  const spaces = await database.instance.spaces.list()
  if (spaces.length !== 1)
    throw new Error(`The database holds ${spaces.length} spaces, and this version serves a single one.`)
  return spaces[0]!.id
}

/** The server's database, created when missing. */
export async function openDatabase(config: DatabaseConfig): Promise<Database> {
  if (config.driver === 'sqlite')
    return sqliteDatabase(openSqlite(config.path))
  if (config.driver === 'postgres')
    return postgresDatabase(connectPostgres(config.url))
  if (!existsSync(config.dir) && existsSync(DEFAULT_SQLITE_PATH))
    console.warn(`[database] ${config.dir} is created empty, and ${DEFAULT_SQLITE_PATH} holds a SQLite database: copy it with \`mise run db:copy-sqlite\`, or keep it with NUXT_DATABASE_DRIVER=sqlite.`)
  return postgresDatabase(await openPglite(config.dir))
}

/** A script's database: one that exists, and a SQLite file read-only unless the script writes. */
export async function openDatabaseFile(config: DatabaseConfig, { readonly }: { readonly: boolean }): Promise<Database> {
  if (config.driver === 'sqlite')
    return sqliteDatabase(openSqliteFile(config.path, { readonly }))
  if (config.driver === 'postgres')
    return postgresDatabase(connectPostgres(config.url))
  return postgresDatabase(await openPglite(config.dir, { create: false }))
}
