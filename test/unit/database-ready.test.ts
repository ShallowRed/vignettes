import type { DatabaseConfig } from '../../layers/studio/server/db/config'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { databaseEnv } from '../../layers/studio/server/db/config'
import { openDatabase } from '../../layers/studio/server/db/open'
import { openPglite, PGLITE_APP_ROLE } from '../../layers/studio/server/db/postgres/index'
import { openSqlite } from '../../layers/studio/server/db/sqlite/index'
import { closeDatabase, databaseReady, servedSpace, useStores } from '../../layers/studio/server/utils/db'
import { withSpace } from '../../layers/studio/server/utils/space'
import { PGLITE_TIMEOUT } from './helpers/adapters'

/**
 * Each driver of the startup checks: its database in `dir`, and how a test
 * changes that database, once migrated, through the default role on PGlite.
 */
const DRIVERS = [
  {
    name: 'sqlite',
    timeout: 10_000,
    config: (dir: string): DatabaseConfig => ({ driver: 'sqlite', path: join(dir, 'slides.db') }),
    async change(dir: string, statements: string[]) {
      const db = openSqlite(join(dir, 'slides.db'))
      for (const statement of statements)
        db.$client.exec(statement)
      db.$client.close()
    },
  },
  {
    name: 'pglite',
    timeout: PGLITE_TIMEOUT,
    config: (dir: string): DatabaseConfig => ({ driver: 'pglite', dir: join(dir, 'pglite') }),
    async change(dir: string, statements: string[]) {
      const connection = await openPglite(join(dir, 'pglite'))
      await connection.db.execute(sql`reset role`)
      for (const statement of statements)
        await connection.db.execute(sql.raw(statement))
      await connection.close()
    },
  },
]

const [, PGLITE] = DRIVERS

/** A database of `driver` in `dir`, migrated as the server finds it, then changed by `statements`. */
async function prepare(driver: typeof DRIVERS[number], dir: string, statements: string[]) {
  const database = await openDatabase(driver.config(dir))
  await database.migrateSchema()
  await database.close()
  await driver.change(dir, statements)
}

describe.each(DRIVERS)('the startup checks ($name)', (driver) => {
  let dir: string
  let warn: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'slides-ready-'))
    for (const [name, value] of Object.entries(databaseEnv(driver.config(dir))))
      vi.stubEnv(name, value)
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(async () => {
    await closeDatabase()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  }, driver.timeout)

  it('serves the single space of the database', async () => {
    await databaseReady()

    await expect(withSpace(servedSpace(), () => useStores().deckMeta.listManaged())).resolves.toEqual([])
    expect(warn).not.toHaveBeenCalled()
  }, driver.timeout)

  it('refuses a database without a space', async () => {
    await prepare(driver, dir, ['DELETE FROM space_names', 'DELETE FROM spaces'])

    await expect(databaseReady()).rejects.toThrow('The database holds 0 spaces, and this version serves a single one.')
  }, driver.timeout)

  it('refuses a database of two spaces', async () => {
    await prepare(driver, dir, driver.name === 'sqlite'
      ? ['DROP TRIGGER spaces_single_row', `INSERT INTO spaces (slug, name) VALUES ('second', 'Second')`]
      : [`INSERT INTO spaces (slug, name) VALUES ('second', 'Second')`])

    await expect(databaseReady()).rejects.toThrow('The database holds 2 spaces, and this version serves a single one.')
  }, driver.timeout)

  it('serves the first space by its name with the space addresses, and refuses a name that no address can hold', async () => {
    await prepare(driver, dir, [])
    vi.stubEnv('NUXT_SPACE_ADDRESSES', '1')
    await expect(databaseReady()).rejects.toThrow('space 1 is named default')
    await closeDatabase()

    await driver.change(dir, [`UPDATE spaces SET slug = 'atelier'`])
    await databaseReady()
    expect(servedSpace()).toBe(1)
  }, driver.timeout)

  it('refuses a space that has had the name of a studio under the deck domain', async () => {
    await prepare(driver, dir, [`UPDATE spaces SET slug = 'atelier'`, `INSERT INTO space_names (name, space_id, created_at) SELECT 'studio', space_id, created_at FROM space_names`])
    vi.stubEnv('NUXT_SPACE_ADDRESSES', '1')
    vi.stubEnv('NUXT_STUDIO_URL', 'http://studio.decks.example')
    vi.stubEnv('NUXT_PUBLIC_DECKS_URL', 'http://decks.example')
    await expect(databaseReady()).rejects.toThrow('a space has had the name studio')
  }, driver.timeout)
})

describe('the row security of a PostgreSQL database at startup', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'slides-ready-'))
    for (const [name, value] of Object.entries(databaseEnv({ driver: 'pglite', dir: join(dir, 'pglite') })))
      vi.stubEnv(name, value)
  })

  afterEach(async () => {
    await closeDatabase()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  }, PGLITE_TIMEOUT)

  it.each([
    { attribute: 'bypassrls', described: 'BYPASSRLS' },
    { attribute: 'superuser', described: 'a superuser' },
  ])('refuses a $attribute role, before the migrations', async ({ attribute, described }) => {
    await PGLITE!.change(dir, [`alter role ${PGLITE_APP_ROLE} ${attribute}`])

    await expect(databaseReady()).rejects.toThrow(`The role ${PGLITE_APP_ROLE} is ${described}, and the row security policies of the spaces do not hold it: connect with a role that is neither.`)

    const connection = await openPglite(join(dir, 'pglite'))
    const { rows } = await connection.db.execute(sql`select to_regclass('public.decks') as decks`) as unknown as { rows: unknown[] }
    await connection.close()
    expect(rows).toEqual([{ decks: null }])
  }, PGLITE_TIMEOUT)

  it('refuses a table of a space whose row security is not enabled and forced', async () => {
    await prepare(PGLITE!, dir, ['alter table decks no force row level security', 'alter table comment_threads disable row level security'])

    await expect(databaseReady()).rejects.toThrow('Row security is not enabled and forced on decks, comment_threads: the rows of a space would be open to the others.')
  }, PGLITE_TIMEOUT)
})

describe('the stores of a space of a database', () => {
  it('need the id of a space', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'slides-ready-'))
    const database = await openDatabase({ driver: 'sqlite', path: join(dir, 'slides.db') })
    try {
      await database.migrateSchema()
      expect(() => database.inSpace(undefined as unknown as number)).toThrow('The stores of a space need the id of a space, and received undefined')
      expect(() => database.inSpace(0)).toThrow(/need the id of a space/)
      expect(database.inSpace(1).deckMeta).toBeDefined()
    }
    finally {
      await database.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
