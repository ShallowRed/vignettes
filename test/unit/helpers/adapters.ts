import type { InstanceStores, SpaceStores } from '../../../layers/studio/server/db/ports'
import type { PostgresDb } from '../../../layers/studio/server/db/postgres/index'
import type { SqliteDb } from '../../../layers/studio/server/db/sqlite/index'
import type { AccountRole } from '../../../layers/studio/shared/access/roles'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { and, asc, eq, getTableName, is, isNull, sql, Table } from 'drizzle-orm'
import { drizzle as drizzleNodePostgres } from 'drizzle-orm/node-postgres'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, beforeEach, inject, vi } from 'vitest'
import { runDataMigrations } from '../../../layers/studio/server/db/data-migrations'
import { TABLE_OWNERS } from '../../../layers/studio/server/db/ownership'
import { drizzleSpaceTransaction, enterSpace, nodePostgresSpaceTransaction, PGLITE_APP_ROLE, postgresInstanceStores, postgresStoresInSpace } from '../../../layers/studio/server/db/postgres/index'
import * as pgSchema from '../../../layers/studio/server/db/postgres/schema'
import { createSqliteInstanceStores, migrateSqlite, openSqlite, sqliteStoresInSpace } from '../../../layers/studio/server/db/sqlite/index'
import * as schema from '../../../layers/studio/server/db/sqlite/schema'

/**
 * The adapters the contract suites run against. A suite takes each entry with
 * `describe.each(ADAPTERS)` and reaches the stores through {@link useAdapter}.
 */

/** A fixed clock for rows whose timestamps do not matter to the test. */
export const NOW = new Date(1700000000000)

type Tables = typeof schema
export type TableName = keyof Tables
export type Row<T extends TableName> = Tables[T]['$inferSelect']
export type NewRow<T extends TableName> = Tables[T]['$inferInsert']

/**
 * Rows of a table, named and shaped as in the SQLite schema, for setting up and
 * checking what no store method exposes. `where` matches every given column.
 */
export interface Rows {
  insert: <T extends TableName>(table: T, values: NewRow<T> | NewRow<T>[]) => Promise<Row<T>[]>
  select: <T extends TableName>(table: T, where?: Partial<Row<T>>) => Promise<Row<T>[]>
  update: <T extends TableName>(table: T, set: Partial<NewRow<T>>, where: Partial<Row<T>>) => Promise<void>
}

export interface AdapterFixture {
  /** The stores of space 1, the space the migrations create. */
  stores: SpaceStores
  inSpace: (spaceId: number) => SpaceStores
  /** The accounts, their tokens and the spaces. */
  instance: InstanceStores
  /** Adds a space, through the superuser on PostgreSQL, and returns its id. */
  addSpace: () => Promise<number>
  /** The rows of space 1. */
  rows: Rows
  /** The rows of a space, and those of the instance. */
  rowsIn: (spaceId: number) => Rows
  /** Runs the data migrations not applied yet. */
  migrateData: () => Promise<void>
  /** Empties every table but space 1, and restarts the ids. */
  reset: () => Promise<void>
  /** Runs one SQL statement on the database, for a change of its structure that no store makes. */
  execute: (statement: string) => Promise<void>
  /** The SQL of the queries that `work` sends. */
  queriesOf: (work: () => Promise<unknown>) => Promise<string[]>
  close: () => Promise<void>
}

export interface StoreAdapter {
  name: string
  /** A migrated, empty database of this adapter. */
  setup: () => Promise<AdapterFixture>
  /** How long the setup may take, in milliseconds. */
  setupTimeout: number
}

/** Every table but `spaces`, children first, so the foreign keys hold while the tables empty. */
const TABLES: TableName[] = TABLE_OWNERS.map(entry => entry.table).filter(name => name !== 'spaces').reverse()

const table = (name: TableName) => schema[name] as any

/** {@link Rows} over a drizzle SQLite connection. */
export function sqliteRows(db: SqliteDb): Rows {
  const matching = (name: TableName, where: Record<string, unknown> = {}) =>
    and(...Object.entries(where).map(([column, value]) => value === null ? isNull(table(name)[column]) : eq(table(name)[column], value)))

  return {
    async insert(name, values) {
      return db.insert(table(name)).values(values as any).returning().all() as any
    },
    async select(name, where) {
      return db.select().from(table(name)).where(matching(name, where)).all() as any
    },
    async update(name, set, where) {
      db.update(table(name)).set(set as any).where(matching(name, where)).run()
    },
  }
}

/** An in-memory SQLite database, migrated, with the foreign keys enforced. */
export function freshSqlite(): SqliteDb {
  const db = openSqlite(':memory:')
  migrateSqlite(db)
  return db
}

/** Empties every table of a SQLite database but space 1, and restarts its ids. */
export function emptySqlite(db: SqliteDb): void {
  for (const name of TABLES)
    db.delete(table(name)).run()
  db.run(sql`delete from spaces where id <> 1`)
  db.run(sql`update spaces set slug = 'default', name = 'Default', publishes = 1`)
  db.run(sql`insert into space_names (name, space_id, created_at) values ('default', 1, 0)`)
  db.run(sql`delete from sqlite_sequence`)
}

async function setupSqlite(): Promise<AdapterFixture> {
  const db = freshSqlite()
  const stores = sqliteStoresInSpace(db, 1)
  const rows = sqliteRows(db)
  return {
    stores,
    inSpace: spaceId => sqliteStoresInSpace(db, spaceId),
    instance: createSqliteInstanceStores(db),
    async addSpace() {
      const [space] = await rows.insert('spaces', { slug: 'second', name: 'Second' })
      return space!.id
    },
    rows,
    rowsIn: () => rows,
    migrateData: () => runDataMigrations(stores.rewrites),
    async reset() {
      emptySqlite(db)
    },
    async execute(statement) {
      db.run(sql.raw(statement))
    },
    async queriesOf(work) {
      const prepare = vi.spyOn(db.$client, 'prepare')
      try {
        await work()
        return prepare.mock.calls.map(([query]) => query)
      }
      finally {
        prepare.mockRestore()
      }
    },
    async close() {
      db.$client.close()
    },
  }
}

const pgTable = (name: TableName) => pgSchema[name] as any

/**
 * {@link Rows} of a space over a PostgreSQL connection, each call in a
 * transaction that sets the space. A select lists the rows by primary key, the
 * order SQLite gives its rowid tables.
 */
export function postgresRows(root: PostgresDb, spaceId = 1): Rows {
  const inSpace = <T>(work: (db: PostgresDb) => Promise<T>) => root.transaction(async (db) => {
    await db.execute(enterSpace(spaceId))
    return work(db)
  })
  const matching = (name: TableName, where: Record<string, unknown> = {}) =>
    and(...Object.entries(where).map(([column, value]) => value === null ? isNull(pgTable(name)[column]) : eq(pgTable(name)[column], value)))
  const primaryKey = (name: TableName) => {
    const config = getTableConfig(pgTable(name))
    const columns = config.primaryKeys[0]?.columns ?? config.columns.filter(column => column.primary)
    return columns.map(column => asc(column))
  }

  return {
    async insert(name, values) {
      return inSpace(db => db.insert(pgTable(name)).values(values as any).returning()) as any
    },
    async select(name, where) {
      return inSpace(db => db.select().from(pgTable(name)).where(matching(name, where)).orderBy(...primaryKey(name))) as any
    },
    async update(name, set, where) {
      await inSpace(db => db.update(pgTable(name)).set(set as any).where(matching(name, where)))
    },
  }
}

/** Every table but `spaces` and `users`, by its SQL name, for the reset between tests: `spaces` names `users`, and a truncation of one would empty the other. */
const PG_TABLES = TABLES.filter(name => name !== 'users').map(name => getTableConfig(pgTable(name)).name).join(', ')

/** The SQL names of the tables a schema module declares, sorted. */
export function schemaTableNames(module: Record<string, unknown>): string[] {
  return Object.values(module).filter(value => is(value, Table)).map(table => getTableName(table as Table)).sort()
}

/** PGlite starts a PostgreSQL in WebAssembly: several seconds on a CI runner. */
export const PGLITE_TIMEOUT = 60_000

const templateDump = () => new Blob([readFileSync(inject('pgliteTemplate'))])

/** Makes the directory of a migrated, empty PGlite database, for the processes a test starts. */
export async function makePgliteDir(dir: string): Promise<void> {
  await (await PGlite.create({ dataDir: dir, loadDataDir: templateDump() })).close()
}

/**
 * An in-memory PGlite database, loaded from the migrated template of the run
 * (`pglite-template.ts`), under the role of the application, which the load
 * does not keep.
 */
export async function freshPglite(): Promise<{ db: PostgresDb, queries: string[], inSpace: (spaceId: number) => SpaceStores, close: () => Promise<void> }> {
  const client = await PGlite.create({ loadDataDir: templateDump() })
  await client.exec(`set role ${PGLITE_APP_ROLE}`)
  const queries: string[] = []
  const db = drizzle({ client, schema: pgSchema, logger: { logQuery: query => void queries.push(query) } })
  const transaction = drizzleSpaceTransaction(db)
  return { db, queries, inSpace: spaceId => postgresStoresInSpace(db, transaction, spaceId), close: () => client.close() }
}

/**
 * The stores of two spaces through the transactions of node-postgres: its pool
 * has one client, which sends its queries to a PGlite database, and refuses a
 * query sent outside that client.
 */
export async function freshNodePostgres(): Promise<{ inSpace: (spaceId: 1 | 2) => SpaceStores, close: () => Promise<void> }> {
  const pglite = await PGlite.create({ loadDataDir: templateDump() })
  await pglite.exec(`insert into spaces (slug, name) values ('second', 'Second'); set role ${PGLITE_APP_ROLE}`)
  const client = {
    async query(query: string | { text: string, rowMode?: 'array' }, values: unknown[] = []) {
      if (typeof query === 'string')
        return pglite.exec(query)
      const { rows, affectedRows } = await pglite.query(query.text, values, { rowMode: query.rowMode })
      return { rows, rowCount: affectedRows }
    },
    release() {},
  }
  const pool = {
    connect: async () => client,
    async query() {
      throw new Error('a query left the client of the transaction')
    },
  } as unknown as Parameters<typeof nodePostgresSpaceTransaction>[0]
  const db = drizzleNodePostgres({ client: pool, schema: pgSchema })
  const transaction = nodePostgresSpaceTransaction(pool, db)
  return { inSpace: spaceId => postgresStoresInSpace(db, transaction, spaceId), close: () => pglite.close() }
}

async function setupPglite(): Promise<AdapterFixture> {
  const { db, queries, inSpace, close } = await freshPglite()
  const stores = inSpace(1)
  return {
    stores,
    inSpace,
    instance: postgresInstanceStores(db),
    async addSpace() {
      await db.execute(sql`reset role`)
      try {
        const [space] = await db.insert(pgSchema.spaces).values({ slug: 'second', name: 'Second' }).returning()
        return space!.id
      }
      finally {
        await db.execute(sql.raw(`set role ${PGLITE_APP_ROLE}`))
      }
    },
    rows: postgresRows(db),
    rowsIn: spaceId => postgresRows(db, spaceId),
    migrateData: () => runDataMigrations(stores.rewrites),
    async reset() {
      await db.execute(sql.raw(`truncate ${PG_TABLES} restart identity cascade`))
      await db.execute(sql`delete from spaces where id <> 1`)
      await db.execute(sql`delete from users`)
      await db.execute(sql`select setval(pg_get_serial_sequence('users', 'id'), 1, false)`)
      await db.execute(sql`update spaces set slug = 'default', name = 'Default', publishes = true`)
      await db.execute(sql`insert into space_names (name, space_id, created_at) values ('default', 1, now())`)
      await db.execute(sql`select setval(pg_get_serial_sequence('spaces', 'id'), 1)`)
    },
    async execute(statement) {
      await db.execute(sql.raw(statement))
    },
    async queriesOf(work) {
      const first = queries.length
      await work()
      return queries.slice(first)
    },
    close,
  }
}

export const ADAPTERS: StoreAdapter[] = [
  { name: 'sqlite', setup: setupSqlite, setupTimeout: 10_000 },
  { name: 'pglite', setup: setupPglite, setupTimeout: PGLITE_TIMEOUT },
]

/**
 * Opens the adapter once for the file and empties it before every test. The
 * returned object reads the open fixture, so a suite can hold it from its body.
 */
export function useAdapter(adapter: StoreAdapter): AdapterFixture {
  let fixture: AdapterFixture | undefined
  const open = () => {
    if (!fixture)
      throw new Error(`the ${adapter.name} adapter is used outside a test`)
    return fixture
  }
  beforeAll(async () => {
    fixture = await adapter.setup()
  }, adapter.setupTimeout)
  beforeEach(() => open().reset())
  afterAll(() => fixture?.close(), adapter.setupTimeout)
  return {
    get stores() {
      return open().stores
    },
    inSpace: spaceId => open().inSpace(spaceId),
    get instance() {
      return open().instance
    },
    addSpace: () => open().addSpace(),
    get rows() {
      return open().rows
    },
    rowsIn: spaceId => open().rowsIn(spaceId),
    migrateData: () => open().migrateData(),
    queriesOf: work => open().queriesOf(work),
    reset: () => open().reset(),
    execute: statement => open().execute(statement),
    close: () => open().close(),
  }
}

/** A deck row with fail-closed defaults, written past the stores. */
export async function seedDeck(rows: Rows, slug: string, over: Partial<NewRow<'decks'>> = {}): Promise<void> {
  await rows.insert('decks', { slug, title: slug, createdAt: NOW, updatedAt: NOW, ...over })
}

/**
 * A user row and its membership of the space of `rows`, a viewer unless `role`
 * says otherwise; `providerId` defaults to the id so the identity index stays
 * unique.
 */
export async function seedUser(rows: Rows, id: number, login: string, { role = 'viewer', ...over }: Partial<NewRow<'users'>> & { role?: AccountRole } = {}): Promise<void> {
  await rows.insert('users', { id, login, providerId: String(id), createdAt: NOW, lastLoginAt: NOW, ...over })
  await rows.insert('spaceMembers', { userId: id, role })
}

/** The queries that read the text of a row, and not its weight alone, which the database computes. */
export function queriesOfTexts(queries: string[]): string[] {
  return queries.filter(query => /"raw"|\*/.test(query.replace(/octet_length\([^)]*\)|length\(cast\([^)]*\)\)/g, '')))
}
