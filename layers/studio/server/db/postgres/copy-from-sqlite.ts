import type { SqliteDb } from '../sqlite/index.ts'
import type { PostgresDb } from './index.ts'
import { count, getTableName, sql } from 'drizzle-orm'
import { TABLE_OWNERS } from '../ownership.ts'
import * as sqlite from '../sqlite/schema.ts'
import { enterSpace } from './index.ts'
import * as postgres from './schema.ts'

/** The tables of the instance and those of a space, each after the ones its foreign keys name. */
const INSTANCE_TABLES = TABLE_OWNERS.filter(entry => entry.owner === 'instance').map(entry => entry.table)
const SPACE_TABLES = TABLE_OWNERS.filter(entry => entry.owner === 'space').map(entry => entry.table)

/**
 * The tables the migrations fill: the space they create, and the membership
 * of each account, which their triggers write as the copy inserts the accounts.
 */
const MIGRATION_ROWS: readonly string[] = ['spaces', 'spaceMembers']

/** The tables whose id comes from a sequence. */
const SEQUENCED = ['users', 'deckVersions', 'commentThreads', 'commentMessages', 'deckDraftSnapshots', 'personalTokens'] as const

/** Rows per insert, under the 65,535 parameters of a PostgreSQL statement. */
const BATCH = 1000

/**
 * Copies every row of a SQLite database into an empty PostgreSQL one, in one
 * transaction, then moves the id sequences past the ids the source gave, and
 * never back. Both schemas name their columns alike, so a row passes from one
 * to the other as it is. The rows of a space pass under the setting of that
 * space, which the row security policies read. A server that started on the
 * target has recorded its data migrations there: the copy replaces these rows
 * with the ones of the source. The copy keeps the space the target holds, and
 * gives each membership the role of the source. Returns the number of rows
 * copied per table.
 */
export async function copySqliteToPostgres(source: SqliteDb, target: PostgresDb): Promise<Record<string, number>> {
  const copied: Record<string, number> = {}
  const spaces = source.select({ id: sqlite.spaces.id }).from(sqlite.spaces).all()
  await target.transaction(async (tx) => {
    const insert = async (name: typeof TABLE_OWNERS[number]['table'], rows: object[]) => {
      for (let from = 0; from < rows.length; from += BATCH) {
        const statement = tx.insert(postgres[name]).values(rows.slice(from, from + BATCH) as any)
        if (name === 'spaces')
          await statement.onConflictDoNothing()
        else if (name === 'spaceMembers')
          await statement.onConflictDoUpdate({ target: [postgres.spaceMembers.spaceId, postgres.spaceMembers.userId], set: { role: sql`excluded.role` } })
        else
          await statement
      }
      copied[getTableName(postgres[name])] = (copied[getTableName(postgres[name])] ?? 0) + rows.length
    }
    for (const { id } of spaces) {
      await tx.execute(enterSpace(id))
      for (const name of [...INSTANCE_TABLES, ...SPACE_TABLES].filter(name => name !== 'dataMigrations' && !MIGRATION_ROWS.includes(name))) {
        const [existing] = await tx.select({ n: count() }).from(postgres[name])
        if (existing!.n > 0)
          throw new Error(`The target database already holds rows in ${getTableName(postgres[name])}: copy into an empty database.`)
      }
    }
    for (const name of INSTANCE_TABLES)
      await insert(name, source.select().from(sqlite[name]).all())
    for (const { id } of spaces) {
      await tx.execute(enterSpace(id))
      await tx.delete(postgres.dataMigrations)
      for (const name of SPACE_TABLES)
        await insert(name, source.select().from(sqlite[name]).all().filter(row => row.spaceId === id))
    }
    for (const name of SEQUENCED) {
      const table = postgres[name]
      // `sqlite_sequence` holds the highest id SQLite gave, a removed row's included.
      const given = source.get<{ seq: number } | undefined>(sql`select seq from sqlite_sequence where name = ${getTableName(sqlite[name])}`)?.seq ?? 0
      const sequence = sql`pg_get_serial_sequence(${getTableName(table)}, 'id')`
      await tx.execute(sql`select setval(${sequence}, greatest(coalesce(max(${table.id}), 0), ${given}, nextval(${sequence}))) from ${table}`)
    }
  })
  return copied
}
