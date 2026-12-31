import type { SqliteDb } from '../sqlite/index.ts'
import type { PostgresDb } from './index.ts'
import { Buffer } from 'node:buffer'
import { isDeepStrictEqual } from 'node:util'
import { count, getTableName, sql } from 'drizzle-orm'
import { TABLE_OWNERS } from '../ownership.ts'
import * as sqlite from '../sqlite/schema.ts'
import { enterSpace } from './index.ts'
import * as postgres from './schema.ts'

/** The tables of the instance and those of a space, each after the ones its foreign keys name. */
const INSTANCE_TABLES = TABLE_OWNERS.filter(entry => entry.owner === 'instance').map(entry => entry.table)
const SPACE_TABLES = TABLE_OWNERS.filter(entry => entry.owner === 'space').map(entry => entry.table)

/** The tables whose id comes from a sequence. */
const SEQUENCED = ['users', 'deckVersions', 'commentThreads', 'commentMessages', 'deckDraftSnapshots', 'personalTokens'] as const

/** The tables that a target holds rows in before the copy: the migrations and the first start write them. */
const WRITTEN_AT_START: string[] = ['dataMigrations', 'spaces', 'spaceNames']

/** Rows per insert, under the 65,535 parameters of a PostgreSQL statement. */
const BATCH = 1000

/**
 * The rows as sorted text, equal for the same rows in another order. Bytes
 * become base64, since each driver has its own class for them.
 */
function comparable(rows: object[]): string[] {
  return rows.map(row => JSON.stringify(Object.entries(row)
    .map(([column, value]) => [column, value instanceof Uint8Array ? Buffer.from(value).toString('base64') : value])
    .sort(([a], [b]) => a < b ? -1 : 1))).sort()
}

/**
 * Copies every row of a SQLite database into an empty PostgreSQL one, in one
 * transaction, which reads each table back and fails on a table that differs
 * from the source, then moves the id sequences past the ids the source gave,
 * and never back. Both schemas name their columns alike, so a row passes from
 * one to the other as it is. The rows of a space pass under the setting of that
 * space, which the row security policies read. A server that started on the
 * target has recorded its data migrations there: the copy replaces these rows
 * with the ones of the source. The first space of the target takes the names of
 * the one of the source. A write to the source during the copy fails it, since
 * the tables read before it would miss it. Returns the number of rows copied
 * per table.
 */
export async function copySqliteToPostgres(source: SqliteDb, target: PostgresDb): Promise<Record<string, number>> {
  const copied: Record<string, number> = {}
  // Changes once another connection writes to the file.
  const version = () => source.get<{ data_version: number }>(sql`pragma data_version`).data_version
  const read = version()
  const spaces = source.select({ id: sqlite.spaces.id }).from(sqlite.spaces).all()
  await target.transaction(async (tx) => {
    const insert = async (name: typeof TABLE_OWNERS[number]['table'], rows: object[]) => {
      for (let from = 0; from < rows.length; from += BATCH) {
        const statement = tx.insert(postgres[name]).values(rows.slice(from, from + BATCH) as any)
        if (name === 'spaces')
          await statement.onConflictDoUpdate({ target: postgres.spaces.id, set: { slug: sql`excluded.slug`, name: sql`excluded.name`, publishes: sql`excluded.publishes`, suspensionReason: sql`excluded.suspension_reason`, deckLimit: sql`excluded.deck_limit`, textLimitBytes: sql`excluded.text_limit_bytes`, mediaLimitBytes: sql`excluded.media_limit_bytes`, kind: sql`excluded.kind`, createdAt: sql`excluded.created_at`, createdBy: sql`excluded.created_by`, closingAt: sql`excluded.closing_at`, purgingAt: sql`excluded.purging_at`, purgedAt: sql`excluded.purged_at` } })
        else
          await statement
      }
      const written = await tx.select().from(postgres[name])
      if (!isDeepStrictEqual(comparable(written), comparable(rows)))
        throw new Error(`The rows of ${getTableName(postgres[name])} in the target differ from the source: nothing is copied.`)
      copied[getTableName(postgres[name])] = (copied[getTableName(postgres[name])] ?? 0) + rows.length
    }
    // The copy replaces the names of the spaces: another space would lose its own.
    if ((await tx.select({ id: postgres.spaces.id }).from(postgres.spaces)).some(({ id }) => !spaces.some(space => space.id === id)))
      throw new Error('The target database already holds rows in spaces: copy into an empty database.')
    for (const { id } of spaces) {
      await tx.execute(enterSpace(id))
      for (const name of [...INSTANCE_TABLES, ...SPACE_TABLES].filter(name => !WRITTEN_AT_START.includes(name))) {
        const [existing] = await tx.select({ n: count() }).from(postgres[name])
        if (existing!.n > 0)
          throw new Error(`The target database already holds rows in ${getTableName(postgres[name])}: copy into an empty database.`)
      }
    }
    await tx.delete(postgres.spaceNames)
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
    if (version() !== read)
      throw new Error('The source changed during the copy: stop its instance, then copy again.')
  })
  return copied
}
