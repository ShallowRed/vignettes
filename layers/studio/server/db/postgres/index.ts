import type { SQL } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import type { InstanceStores, SpaceStores } from '../ports.ts'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { PGlite } from '@electric-sql/pglite'
import { getTableName, sql } from 'drizzle-orm'
import { drizzle as drizzleNodePostgres, NodePgSession, NodePgTransaction } from 'drizzle-orm/node-postgres'
import { migrate as migrateNodePostgres } from 'drizzle-orm/node-postgres/migrator'
import { PgDialect } from 'drizzle-orm/pg-core'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import pg from 'pg'
import { MIGRATION_STEPS, pendingMigrations, refuseJoinedSteps } from '../migration-steps.ts'
import { TABLE_OWNERS } from '../ownership.ts'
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
import { lockPgliteDir } from './pglite-lock.ts'
import { createProjectPermissionStore } from './project-permission-store.ts'
import { createProjectStore } from './project-store.ts'
import { createPurgeStore } from './purge-store.ts'
import { withoutValues } from './query-errors.ts'
import * as schema from './schema.ts'
import { createSnapshotStore } from './snapshot-store.ts'
import { createSpaceStore } from './space-store.ts'
import { createTokenStore } from './token-store.ts'
import { createVersionHistory } from './version-history.ts'

/** A PostgreSQL database or transaction, through node-postgres or PGlite. */
export type PostgresDb = PgDatabase<PgQueryResultHKT, typeof schema>

/** An open PostgreSQL database and what its driver does for it. */
export interface PostgresConnection {
  db: PostgresDb
  /** The tags of the migrations that the database lacks. */
  pendingMigrations: () => Promise<string[]>
  /** The stores of a space, each call in its transaction (`postgresStoresInSpace`). */
  inSpace: (spaceId: number) => SpaceStores
  instance: InstanceStores
  /** The tables of a space whose row security is not both enabled and forced. */
  unforcedTables: () => Promise<string[]>
  /** Applies the pending schema migrations, under a role that the row security policies hold. */
  migrate: () => Promise<void>
  /**
   * Runs `work` while this connection holds the migration lock of the
   * database. Two containers start together during a deployment: the second
   * waits, then finds the migrations applied.
   */
  exclusive: <T>(work: () => Promise<T>) => Promise<T>
  close: () => Promise<void>
}

/** The key of the advisory lock the migrations take. */
const MIGRATION_LOCK = sql`hashtext('vignettes.migrations')`

/** Runs `work` between the lock and the unlock that `query` sends on one session. */
async function withMigrationLock<T>(query: (statement: SQL) => Promise<unknown>, work: () => Promise<T>): Promise<T> {
  await query(sql`select pg_advisory_lock(${MIGRATION_LOCK})`)
  try {
    return await work()
  }
  finally {
    await query(sql`select pg_advisory_unlock(${MIGRATION_LOCK})`)
  }
}

/** The migrations folder of the repository, from its root. */
export const MIGRATIONS_DIR = 'layers/studio/server/db/postgres/migrations'

/** The migrations: the repository folder in development, the copy shipped with the output in production. */
const MIGRATION_FOLDERS = [MIGRATIONS_DIR, '.output/server/migrations/postgres']

function migrationsFolder(): string {
  const folder = MIGRATION_FOLDERS.map(path => join(process.cwd(), path)).find(existsSync)
  if (!folder)
    throw new Error(`No migrations folder found (looked in ${MIGRATION_FOLDERS.join(' and ')})`)
  return folder
}

/** The rows of a statement, which node-postgres and PGlite both return under `rows`. */
async function rowsOf<T>(db: PostgresDb, statement: SQL): Promise<T[]> {
  return ((await db.execute(statement)) as unknown as { rows: T[] }).rows
}

/** The creation date of the last migration the database has recorded, if any. */
async function lastMigration(db: PostgresDb): Promise<number | undefined> {
  const [table] = await rowsOf<{ recorded: boolean }>(db, sql`select to_regclass('drizzle.__drizzle_migrations') is not null as recorded`)
  const [last] = table!.recorded ? await rowsOf<{ at: string | null }>(db, sql`select max(created_at)::text as at from drizzle.__drizzle_migrations`) : []
  return last?.at == null ? undefined : Number(last.at)
}

/**
 * The migrations folder, once the pending migrations do not join a migration
 * of `MIGRATION_STEPS` and the one before it on a database that has recorded a
 * migration.
 */
async function folderToMigrate(db: PostgresDb): Promise<string> {
  const folder = migrationsFolder()
  refuseJoinedSteps(folder, await lastMigration(db), MIGRATION_STEPS.postgres)
  return folder
}

/** Refuses a role that the row security policies of the spaces do not hold, before it owns tables. */
async function refuseEscapingRole(db: PostgresDb): Promise<void> {
  const [role] = await rowsOf<{ name: string, superuser: boolean, bypassRls: boolean }>(db, sql`select rolname as name, rolsuper as superuser, rolbypassrls as "bypassRls" from pg_roles where rolname = current_user`)
  if (role!.superuser || role!.bypassRls)
    throw new Error(`The role ${role!.name} is ${role!.superuser ? 'a superuser' : 'BYPASSRLS'}, and the row security policies of the spaces do not hold it: connect with a role that is neither.`)
}

/**
 * Connections to a PostgreSQL server; the URL's `sslmode` sets TLS. Two
 * containers run together during a deployment, and the smallest managed plans
 * accept 30 connections.
 */
const POOL_SIZE = 5

/** The stores of the instance, whose tables have no row security policies. */
export function postgresInstanceStores(db: PostgresDb): InstanceStores {
  const stores = { accounts: createAccountStore(db), tokens: createTokenStore(db), spaces: createSpaceStore(db), purge: createPurgeStore(db) }
  return routeCalls(stores, [], (path, args) => callAt(stores, path, args)) as InstanceStores
}

/** The tables of a space, by their SQL name. */
export const SPACE_TABLES = TABLE_OWNERS.filter(entry => entry.owner === 'space').map(entry => getTableName(schema[entry.table]))

/** What a connection reads through its database, whatever the driver. */
function overDb(db: PostgresDb, transaction: SpaceTransaction): Pick<PostgresConnection, 'db' | 'inSpace' | 'instance' | 'unforcedTables' | 'pendingMigrations'> {
  return {
    db,
    inSpace: spaceId => postgresStoresInSpace(db, transaction, spaceId),
    instance: postgresInstanceStores(db),
    pendingMigrations: async () => pendingMigrations(migrationsFolder(), await lastMigration(db)),
    async unforcedTables() {
      const forced = await rowsOf<{ name: string }>(db, sql`select relname as name from pg_class where relnamespace = 'public'::regnamespace and relrowsecurity and relforcerowsecurity`)
      const names = new Set(forced.map(table => table.name))
      return SPACE_TABLES.filter(name => !names.has(name))
    },
  }
}

/** A PostgreSQL server, through a small pool of node-postgres connections. */
export function connectPostgres(url: string): PostgresConnection {
  const pool = new pg.Pool({ connectionString: url, max: POOL_SIZE })
  const db = drizzleNodePostgres({ client: pool, schema })
  return {
    ...overDb(db, nodePostgresSpaceTransaction(pool, db)),
    async migrate() {
      await refuseEscapingRole(db)
      await migrateNodePostgres(db, { migrationsFolder: await folderToMigrate(db) })
    },
    async exclusive(work) {
      // A session lock: one client of the pool holds it while the others migrate.
      const client = await pool.connect()
      try {
        return await withMigrationLock(statement => drizzleNodePostgres({ client }).execute(statement), work)
      }
      finally {
        client.release()
      }
    },
    close: () => pool.end(),
  }
}

/** The role of the application on PGlite, whose default role is a superuser. */
export const PGLITE_APP_ROLE = 'vignettes_app'

/**
 * Creates the application role of a PGlite database when it is missing, gives
 * it the tables, sequences, functions and migration schema that the default
 * role owns, and runs the session under it, so the row security policies hold
 * it. Runs under the default role, before the migrations.
 */
export async function runAsAppRole(client: PGlite): Promise<void> {
  await client.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${PGLITE_APP_ROLE}') THEN
    CREATE ROLE ${PGLITE_APP_ROLE} NOSUPERUSER NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT CREATE ON DATABASE %I TO ${PGLITE_APP_ROLE}', current_database());
END $$;
GRANT CREATE ON SCHEMA public TO ${PGLITE_APP_ROLE};
DO $$ DECLARE target record; BEGIN
  -- The tables first: an identity sequence follows its table.
  FOR target IN SELECT format('TABLE %I.%I', n.nspname, c.relname) AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'drizzle') AND c.relowner = 'postgres'::regrole
  UNION ALL SELECT format('FUNCTION %s', p.oid::regprocedure) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proowner = 'postgres'::regrole LOOP
    EXECUTE format('ALTER %s OWNER TO ${PGLITE_APP_ROLE}', target.name);
  END LOOP;
  FOR target IN SELECT format('SEQUENCE %I.%I', n.nspname, c.relname) AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'S' AND n.nspname IN ('public', 'drizzle') AND c.relowner = 'postgres'::regrole LOOP
    EXECUTE format('ALTER %s OWNER TO ${PGLITE_APP_ROLE}', target.name);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'drizzle' AND nspowner = 'postgres'::regrole) THEN
    ALTER SCHEMA drizzle OWNER TO ${PGLITE_APP_ROLE};
  END IF;
END $$;
SET ROLE ${PGLITE_APP_ROLE};`)
}

/**
 * PGlite, PostgreSQL in the process: in memory without a directory, or in that
 * directory, locked for this process. `create` makes a missing directory. The
 * session runs under {@link PGLITE_APP_ROLE}.
 */
export async function openPglite(dir?: string, { create = true }: { create?: boolean } = {}): Promise<PostgresConnection> {
  let release = () => {}
  if (dir) {
    if (!create && !existsSync(dir))
      throw new Error(`No PGlite database in ${dir}: run \`mise run db:migrate\` first.`)
    mkdirSync(dirname(dir), { recursive: true })
    release = await lockPgliteDir(dir)
  }
  try {
    const client = await PGlite.create(dir)
    await runAsAppRole(client)
    const db = drizzlePglite({ client, schema })
    return {
      ...overDb(db, drizzleSpaceTransaction(db)),
      async migrate() {
        await refuseEscapingRole(db)
        await migratePglite(db, { migrationsFolder: await folderToMigrate(db) })
      },
      exclusive: work => withMigrationLock(statement => db.execute(statement), work),
      async close() {
        await client.close()
        release()
      },
    }
  }
  catch (error) {
    release()
    throw error
  }
}

/** Each store of a space, over a database or a transaction. */
const STORES: { [K in keyof SpaceStores]: (db: PostgresDb) => SpaceStores[K] } = {
  content: createDbContent,
  versionHistory: createVersionHistory,
  deckMeta: createDeckMeta,
  deckDirectory: db => createDbDirectory(db).decks,
  projectDirectory: db => createDbDirectory(db).projects,
  projects: createProjectStore,
  deckGrants: createPermissionStore,
  projectGrants: createProjectPermissionStore,
  members: createMemberStore,
  comments: createCommentStore,
  drafts: createDraftStore,
  snapshots: createSnapshotStore,
  mediaIndex: createMediaIndex,
  catalog: createCatalogStore,
  archive: createContentArchive,
  rewrites: createContentRewrites,
}

/**
 * The statement that sets, for the rest of the transaction, the space that the
 * row security policies and the `space_id` defaults read. The id is a literal,
 * so that the statement follows `begin` in a query without parameters.
 */
export function enterSpace(spaceId: number): SQL {
  if (!Number.isSafeInteger(spaceId) || spaceId <= 0)
    throw new Error(`The space setting needs the id of a space, and received ${String(spaceId)}`)
  return sql.raw(`select set_config('vignettes.space', '${spaceId}', true)`)
}

/**
 * The statement that sets, for the rest of the transaction, the account whose
 * memberships the policy `own_memberships` lets it read, in every space. The
 * policy opens nothing in a transaction that sets a space too: the role of an
 * account in another space would add to the one of that space.
 */
export function asAccount(id: number): SQL {
  if (!Number.isSafeInteger(id) || id <= 0)
    throw new Error(`The account setting needs the id of an account, and received ${String(id)}`)
  return sql.raw(`select set_config('vignettes.account', '${id}', true)`)
}

/** Runs `work` in a transaction of one connection that sets the space. */
export type SpaceTransaction = <T>(spaceId: number, work: (tx: PostgresDb) => Promise<T>) => Promise<T>

const dialect = new PgDialect()

/**
 * Transactions on a client of `pool`, built as drizzle's own `transaction`
 * builds them, opened by one query that begins the transaction and sets the
 * space.
 */
export function nodePostgresSpaceTransaction(pool: pg.Pool, db: PostgresDb): SpaceTransaction {
  const { fullSchema, schema: tables, tableNamesMap } = db._
  const relations = tables && { fullSchema, schema: tables, tableNamesMap }
  return async (spaceId, work) => {
    const begin = `begin; ${dialect.sqlToQuery(enterSpace(spaceId)).sql}`
    const client = await pool.connect()
    try {
      // In the `try`: a setting that fails after `begin` leaves the transaction
      // open, and `rollback` ends it before the client goes back to the pool.
      await client.query(begin)
      const result = await work(new NodePgTransaction(dialect, new NodePgSession(client, dialect, relations), relations))
      await client.query('commit')
      return result
    }
    catch (error) {
      await client.query('rollback')
      throw error
    }
    finally {
      client.release()
    }
  }
}

/**
 * Transactions that drizzle opens, the space set by a second query: for the
 * stores of the instance that enter a space, and on PGlite, which runs in the
 * process: `PGlite.transaction` sends `begin` itself, and the client holds its
 * other queries until the transaction ends.
 */
export function drizzleSpaceTransaction(db: PostgresDb): SpaceTransaction {
  return async (spaceId, work) => {
    const setting = enterSpace(spaceId)
    return db.transaction(async (tx) => {
      await tx.execute(setting)
      return work(tx)
    })
  }
}

/** The members of the ports that answer without a promise, so outside a transaction. */
const SYNCHRONOUS = new Set(['isWritable'])

type Call = (path: string[], args: unknown[]) => Promise<unknown>

/** `store` with each method, nested ones included, replaced by `call` of its path, whose errors carry no value of a query (`withoutValues`). */
function routeCalls(store: object, path: string[], call: Call): object {
  return Object.fromEntries(Object.entries(store).map(([name, member]) => {
    if (typeof member === 'function' && !SYNCHRONOUS.has(name)) {
      return [name, async (...args: unknown[]) => {
        try {
          return await call([...path, name], args)
        }
        catch (error) {
          throw withoutValues(error)
        }
      }]
    }
    if (member !== null && typeof member === 'object')
      return [name, routeCalls(member, [...path, name], call)]
    return [name, member]
  }))
}

/** Calls the method at `path` of `store`, on the object that holds it. */
function callAt(store: any, path: string[], args: unknown[]): Promise<unknown> {
  const holder = path.slice(0, -1).reduce((member, name) => member[name], store)
  return holder[path.at(-1)!](...args)
}

/**
 * The stores of a space: each call runs the store in a `transaction` that sets
 * the space setting that the row security policies and the `space_id`
 * defaults read.
 */
export function postgresStoresInSpace(db: PostgresDb, transaction: SpaceTransaction, spaceId: number): SpaceStores {
  return Object.fromEntries(Object.entries(STORES).map(([name, create]) => [
    name,
    routeCalls(create(db), [], (path, args) => transaction(spaceId, tx => callAt(create(tx), path, args))),
  ])) as unknown as SpaceStores
}
