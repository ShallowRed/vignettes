import { is, Table } from 'drizzle-orm'
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core'
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vitest'
import { TABLE_OWNERS } from '../../layers/studio/server/db/ownership'
import * as postgres from '../../layers/studio/server/db/postgres/schema'
import * as sqlite from '../../layers/studio/server/db/sqlite/schema'

const SCHEMAS = [
  { name: 'postgres', schema: postgres as Record<string, unknown>, config: (table: any) => getPgTableConfig(table) },
  { name: 'sqlite', schema: sqlite as Record<string, unknown>, config: (table: any) => getSqliteTableConfig(table) },
]

const listed: string[] = TABLE_OWNERS.map(entry => entry.table)

describe.each(SCHEMAS)('the tables of the $name schema', ({ schema, config }) => {
  const tables = Object.entries(schema).filter(([, value]) => is(value, Table)) as [string, Table][]

  it('each have an owner in ownership.ts', () => {
    expect(listed.toSorted()).toEqual(tables.map(([name]) => name).toSorted())
  })

  it('each come after the tables their foreign keys name in ownership.ts', () => {
    const nameOf = new Map(tables.map(([name, table]) => [table, name]))
    for (const [name, table] of tables) {
      for (const key of config(table).foreignKeys) {
        const referenced = nameOf.get(key.reference().foreignTable)!
        if (referenced !== name)
          expect(listed.indexOf(referenced), `${name} references ${referenced}`).toBeLessThan(listed.indexOf(name))
      }
    }
  })

  it('of a space each have a space_id column, not null, that names a space', () => {
    const spaceTables = TABLE_OWNERS.filter(entry => entry.owner === 'space').map(entry => entry.table)
    for (const name of spaceTables) {
      const { columns, foreignKeys } = config(schema[name])
      const column = columns.find(column => column.name === 'space_id')
      expect(column?.notNull, `${name}.space_id`).toBe(true)
      expect(foreignKeys.some(key => key.reference().columns.map(column => column.name).join() === 'space_id' && key.reference().foreignTable === schema.spaces), `${name}.space_id references spaces`).toBe(true)
    }
  })
})
