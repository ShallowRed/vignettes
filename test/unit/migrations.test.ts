import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { PGlite } from '@electric-sql/pglite'
import Database from 'better-sqlite3'
import { sql } from 'drizzle-orm'
import { migrate as migrateSqliteFolder } from 'drizzle-orm/better-sqlite3/migrator'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate as migratePgliteFolder } from 'drizzle-orm/pglite/migrator'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { openPglite, MIGRATIONS_DIR as POSTGRES_MIGRATIONS, postgresInstanceStores, postgresStoresInSpace } from '../../layers/studio/server/db/postgres/index'
import * as pgSchema from '../../layers/studio/server/db/postgres/schema'
import { createSqliteInstanceStores, migrateSqlite, openSqlite, MIGRATIONS_DIR as REPOSITORY_MIGRATIONS, sqliteStoresInSpace } from '../../layers/studio/server/db/sqlite/index'
import { freshSqlite, PGLITE_TIMEOUT } from './helpers/adapters'

const MIGRATIONS_DIR = join(process.cwd(), REPOSITORY_MIGRATIONS)

// freshSqlite() applies the chain with drizzle's journal-based migrate(), the same
// mechanism as the boot plugin, so a non-idempotent migration (the classic
// deploy breaker) is caught here rather than on the next production boot.

describe('database migrations', () => {
  it('apply cleanly from an empty database', () => {
    const db = freshSqlite()
    const columns = db.all<{ name: string }>(sql`PRAGMA table_info(decks)`).map(c => c.name)
    // 0009 is the latest migration; its column proves the chain ran to the end.
    expect(columns).toContain('deleted_at')
  })

  it('are idempotent: re-running migrate() is a no-op', () => {
    const db = freshSqlite()
    // Second pass over the same database must not re-run or throw.
    expect(() => migrateSqlite(db)).not.toThrow()
  })

  it('refuse a database that holds a row whose foreign key names no row', () => {
    const db = freshSqlite()
    db.$client.pragma('foreign_keys = OFF')
    db.$client.prepare(`INSERT INTO deck_permissions (deck_slug, user_id, role, granted_by, created_at) VALUES ('gone', 7, 'viewer', 'boss', 0)`).run()
    expect(() => migrateSqlite(db)).toThrow(/^The database holds foreign keys that name no row \(2\), the first in deck_permissions, parent \w+, before the migrations$/)
  })

  it('0010 backfills provider identity on a populated database', () => {
    // The production shape: users exist BEFORE 0010 runs. Without the backfill,
    // every row would share ('github', '') and the unique index would refuse to
    // build — an empty-database run cannot catch that.
    const sqlite = new Database(':memory:')
    const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
    for (const file of files.filter(f => f < '0010'))
      sqlite.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8').replaceAll('--> statement-breakpoint', ''))

    const now = Date.now()
    const insert = sqlite.prepare('INSERT INTO users (id, login, role, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)')
    insert.run(101, 'alice', 'owner', now, now)
    insert.run(202, 'bob', 'viewer', now, now)

    for (const file of files.filter(f => f >= '0010'))
      sqlite.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8').replaceAll('--> statement-breakpoint', ''))

    const rows = sqlite.prepare('SELECT id, provider, provider_id FROM users ORDER BY id').all() as
      { id: number, provider: string, provider_id: string }[]
    expect(rows).toEqual([
      { id: 101, provider: 'github', provider_id: '101' },
      { id: 202, provider: 'github', provider_id: '202' },
    ])
  })
})

/** A copy of a migrations folder that stops before `tag`, the folder of an instance that has not taken it yet. */
function migrationsBefore(folder: string, tag: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'slides-migrations-'))
  const journal = JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf-8')) as { entries: { tag: string }[] }
  journal.entries = journal.entries.filter(entry => entry.tag < tag)
  mkdirSync(join(dir, 'meta'))
  writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify(journal))
  for (const entry of journal.entries)
    copyFileSync(join(folder, `${entry.tag}.sql`), join(dir, `${entry.tag}.sql`))
  return dir
}

describe('the account ids on a populated database', () => {
  const carol = { provider: 'google' as const, providerId: 'sub-carol', login: 'carol@example.com' }

  it('0019 of SQLite keeps the accounts and their grants, and gives no id twice', async () => {
    const db = openSqlite(':memory:')
    const before = migrationsBefore(MIGRATIONS_DIR, '0019')
    migrateSqliteFolder(db, { migrationsFolder: before })
    rmSync(before, { recursive: true })
    // The columns the tables had then: the schema module describes the last migration.
    const insert = db.$client.prepare('INSERT INTO users (id, provider_id, login, created_at, last_login_at) VALUES (?, ?, ?, 0, 0)')
    insert.run(101, '101', 'alice')
    insert.run(202, '202', 'bob')
    db.$client.exec(`INSERT INTO decks (slug, title, created_at, updated_at) VALUES ('deck', 'deck', 0, 0)`)
    db.$client.exec(`INSERT INTO deck_permissions (deck_slug, user_id, role, granted_by, created_at) VALUES ('deck', 202, 'editor', 'alice', 0)`)

    // The rebuild drops `users` while `deck_permissions` names it.
    migrateSqlite(db)
    const stores = sqliteStoresInSpace(db, 1)
    const { accounts } = createSqliteInstanceStores(db)

    expect(db.$client.pragma('foreign_keys', { simple: true })).toBe(1)
    expect((await stores.members.list()).map(account => account.id)).toEqual([101, 202])
    expect((await stores.deckGrants.listForDeck('deck')).map(grant => grant.userId)).toEqual([202])
    await expect(accounts.getAccount(101)).resolves.toEqual({ login: 'alice', sessionVersion: 0 })
    await expect(stores.members.roleOf(101)).resolves.toBe('viewer')
    await accounts.remove(202)
    await expect(accounts.upsertOAuthLogin(carol)).resolves.toMatchObject({ id: 203 })
    db.$client.close()
  })

  it('0001 of PostgreSQL starts the sequence past the existing ids', async () => {
    const client = await PGlite.create()
    const db = drizzle({ client, schema: pgSchema })
    const folder = join(process.cwd(), POSTGRES_MIGRATIONS)
    const before = migrationsBefore(folder, '0001')
    await migratePgliteFolder(db, { migrationsFolder: before })
    rmSync(before, { recursive: true })
    await client.query(`INSERT INTO users (id, provider_id, login, created_at, last_login_at) VALUES (101, '101', 'alice', now(), now())`)

    await migratePgliteFolder(db, { migrationsFolder: folder })

    const { accounts } = postgresInstanceStores(db)
    await accounts.upsertOnLogin({ id: 50, login: 'dev-owner' })
    const { id } = await accounts.upsertOAuthLogin(carol)
    expect(id).toBeGreaterThan(101)
    await client.close()
  }, PGLITE_TIMEOUT)
})

/** The Nitro app a plugin receives, reduced to the hooks it registers. */
function fakeNitroApp() {
  const hooks = new Map<string, () => unknown>()
  return {
    app: { hooks: { hook: (name: string, fn: () => unknown) => hooks.set(name, fn) } } as any,
    call: (name: string) => hooks.get(name)!(),
  }
}

/**
 * Each driver of the boot tests: the environment that selects it in `dir`, and
 * a database there whose first migration fails, since `decks` exists already.
 */
const BOOT_DRIVERS = [
  {
    name: 'sqlite',
    timeout: 10_000,
    env: (dir: string) => ({ NUXT_DATABASE_DRIVER: 'sqlite', NUXT_DB_PATH: join(dir, 'slides.db') }),
    async break(dir: string) {
      const sqlite = new Database(join(dir, 'slides.db'))
      sqlite.exec('CREATE TABLE decks (slug text)')
      sqlite.close()
    },
  },
  {
    name: 'pglite',
    timeout: PGLITE_TIMEOUT,
    env: (dir: string) => ({ NUXT_DATABASE_DRIVER: '', NUXT_DATABASE_URL: '', NUXT_PGLITE_DIR: join(dir, 'pglite') }),
    async break(dir: string) {
      const connection = await openPglite(join(dir, 'pglite'))
      await connection.db.execute(sql`CREATE TABLE decks (slug text)`)
      await connection.close()
    },
  },
]

describe.each(BOOT_DRIVERS)('boot migration plugin ($name)', (driver) => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'slides-boot-'))
    for (const [name, value] of Object.entries(driver.env(dir)))
      vi.stubEnv(name, value)
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
  })

  afterEach(async () => {
    const { closeDatabase } = await import('../../layers/studio/server/utils/db')
    await closeDatabase()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  }, driver.timeout)

  it('holds the requests until the migrations end', async () => {
    const { default: plugin } = await import('../../layers/studio/server/plugins/migrations')
    const { useStores } = await import('../../layers/studio/server/utils/db')
    const { withSpace } = await import('../../layers/studio/server/utils/space')
    const nitro = fakeNitroApp()

    plugin(nitro.app)
    await withSpace(1, async () => {
      expect(() => useStores()).toThrow(/not ready/)
      await nitro.call('request')
      await expect(useStores().deckMeta.listManaged()).resolves.toEqual([])
    })
  }, driver.timeout)

  it('stops the process when a migration fails', async () => {
    await driver.break(dir)
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { default: plugin } = await import('../../layers/studio/server/plugins/migrations')
    const nitro = fakeNitroApp()

    plugin(nitro.app)
    await nitro.call('request')
    expect(exit).toHaveBeenCalledWith(1)
  }, driver.timeout)
})

describe('the migration lock of PostgreSQL', () => {
  let connection: Awaited<ReturnType<typeof openPglite>>
  const advisoryLocks = async () => {
    const result = await connection.db.execute(sql`select count(*)::int as n from pg_locks where locktype = 'advisory'`)
    return (result as unknown as { rows: { n: number }[] }).rows[0]!.n
  }

  beforeAll(async () => {
    connection = await openPglite()
  }, PGLITE_TIMEOUT)

  afterAll(() => connection.close(), PGLITE_TIMEOUT)

  it('holds an advisory lock while the work runs, and releases it after a failure', async () => {
    await expect(connection.exclusive(advisoryLocks)).resolves.toBe(1)
    expect(await advisoryLocks()).toBe(0)
    await expect(connection.exclusive(async () => {
      throw new Error('migration failed')
    })).rejects.toThrow('migration failed')
    expect(await advisoryLocks()).toBe(0)
  })
})

/** The rows an instance holds before the spaces, in the columns its tables had then. */
function rowsBeforeSpaces(at: string, yes: string, bytes: string): string[] {
  return [
    `INSERT INTO users (id, provider_id, login, role, created_at, last_login_at) VALUES (101, '101', 'alice', 'owner', ${at}, ${at}), (202, '202', 'bob', 'editor', ${at}, ${at}), (303, '303', 'carol', 'viewer', ${at}, ${at})`,
    `INSERT INTO projects (slug, title, created_at, updated_at) VALUES ('atelier', 'Atelier', ${at}, ${at})`,
    `INSERT INTO decks (slug, alias, title, project, published_version_id, managed, created_at, updated_at) VALUES ('deck', 'old-deck', 'Deck', 'atelier', 1, ${yes}, ${at}, ${at})`,
    `INSERT INTO deck_versions (id, deck_slug, raw, published_by, published_at) VALUES (1, 'deck', '# One', 'alice', ${at})`,
    `INSERT INTO deck_draft_snapshots (id, deck_slug, raw, authors, created_at) VALUES (1, 'deck', '# Snapshot', '["alice"]', ${at})`,
    `INSERT INTO deck_drafts (deck_slug, ydoc, updated_at) VALUES ('deck', ${bytes}, ${at})`,
    `INSERT INTO deck_aliases (alias, deck_slug) VALUES ('older-deck', 'deck')`,
    `INSERT INTO deck_permissions (deck_slug, user_id, role, granted_by, created_at) VALUES ('deck', 303, 'editor', 'alice', ${at})`,
    `INSERT INTO project_permissions (project_slug, user_id, role, granted_by, created_at) VALUES ('atelier', 202, 'viewer', 'alice', ${at})`,
    `INSERT INTO deck_media (media_name, deck_slug, origin, created_at) VALUES ('image.png', 'deck', ${yes}, ${at})`,
    `INSERT INTO comment_threads (id, deck_slug, version_id, version_number, slide_index_h, author_user_id, author_login, created_at, updated_at) VALUES (1, 'deck', 1, 1, 0, 202, 'bob', ${at}, ${at})`,
    `INSERT INTO comment_messages (id, thread_id, body, author_user_id, author_login, created_at, updated_at) VALUES (1, 1, 'Hello', 202, 'bob', ${at}, ${at})`,
    `INSERT INTO personal_tokens (id, user_id, name, token_hash, prefix, scope, created_at, expires_at) VALUES (1, 101, 'CLI', 'hash', 'vgt_00000000', 'write', ${at}, ${at})`,
    `INSERT INTO data_migrations (name, applied_at) VALUES ('index-existing-deck-media', ${at})`,
  ]
}

/** The tables of the schema before the spaces. */
const TABLES_BEFORE_SPACES = ['users', 'projects', 'decks', 'deck_versions', 'deck_draft_snapshots', 'deck_drafts', 'deck_aliases', 'deck_permissions', 'project_permissions', 'deck_media', 'comment_threads', 'comment_messages', 'personal_tokens', 'data_migrations']

/** The tables of a space among them. */
const SPACE_TABLES_BEFORE_SPACES = TABLES_BEFORE_SPACES.filter(table => table !== 'users' && table !== 'personal_tokens')

/** What every store reads of the rows of {@link rowsBeforeSpaces}. */
async function expectReadableInSpace(stores: SpaceStores, instance: InstanceStores): Promise<void> {
  expect(await stores.archive.decks()).toEqual([expect.objectContaining({ slug: 'deck', alias: 'old-deck', title: 'Deck', project: 'atelier', raw: '# One', publishedVersionId: 1, managed: true })])
  expect(await stores.archive.projects()).toEqual([expect.objectContaining({ slug: 'atelier', title: 'Atelier' })])
  expect(await stores.archive.aliases()).toEqual([{ alias: 'older-deck', slug: 'deck' }])
  expect((await stores.versionHistory.load('deck', 1))?.raw).toBe('# One')
  expect(await stores.snapshots.list('deck')).toEqual([expect.objectContaining({ id: 1, authors: ['alice'] })])
  expect(await stores.drafts.load('deck')).toEqual(new Uint8Array([1, 2, 3]))
  expect(await stores.deckGrants.listForDeck('deck')).toEqual([expect.objectContaining({ userId: 303, login: 'carol', role: 'editor' })])
  expect(await stores.projectGrants.listForProject('atelier')).toEqual([expect.objectContaining({ userId: 202, login: 'bob', role: 'viewer' })])
  expect(await stores.mediaIndex.decksFor('image.png')).toEqual(['deck'])
  expect(await stores.comments.listForDeck('deck')).toEqual([expect.objectContaining({ id: 1, authorLogin: 'bob', messages: [expect.objectContaining({ body: 'Hello' })] })])
  expect(await stores.rewrites.appliedMigrations()).toEqual(new Set(['index-existing-deck-media']))
  expect(await instance.tokens.listForUser(101)).toEqual([expect.objectContaining({ name: 'CLI', prefix: 'vgt_00000000' })])
  expect(await Promise.all([101, 202, 303].map(id => instance.accounts.getAccount(id)))).toEqual([
    { login: 'alice', sessionVersion: 0 },
    { login: 'bob', sessionVersion: 0 },
    { login: 'carol', sessionVersion: 0 },
  ])
  expect(await Promise.all([101, 202, 303].map(id => stores.members.roleOf(id)))).toEqual(['owner', 'editor', 'viewer'])
}

/**
 * Statements of a server that runs the code before the spaces, which writes the
 * role of an account in `users`, and of one that writes the membership.
 */
const ACCOUNT_WRITES_BEFORE_SPACES = {
  createDave: (at: string) => `INSERT INTO users (id, provider_id, login, role, created_at, last_login_at) VALUES (404, '404', 'dave', 'editor', ${at}, ${at})`,
  promoteDave: `UPDATE users SET role = 'owner' WHERE id = 404`,
  demoteDaveByMembership: `UPDATE space_members SET role = 'viewer' WHERE space_id = 1 AND user_id = 404`,
  dropDaveMembership: `DELETE FROM space_members WHERE space_id = 1 AND user_id = 404`,
  addDaveMembership: `INSERT INTO space_members (space_id, user_id, role) VALUES (1, 404, 'editor')`,
  removeDave: `DELETE FROM users WHERE id = 404`,
}

describe('the migration that adds the spaces, on SQLite', () => {
  const tag = '0023_spaces'
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'slides-spaces-'))
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  /** The columns, foreign keys and indexes of each table. */
  function structure(db: ReturnType<typeof openSqlite>): string[] {
    const client = db.$client
    const tables = (client.prepare(`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'`).all() as { name: string }[]).map(row => row.name)
    return tables.flatMap(table => [
      ...(client.pragma(`table_info(${table})`) as { name: string, type: string, notnull: number, dflt_value: string | null, pk: number }[])
        .map(column => `${table} column ${column.name} ${column.type} notnull=${column.notnull} default=${column.dflt_value} pk=${column.pk}`),
      ...(client.pragma(`foreign_key_list(${table})`) as { table: string, from: string, to: string }[])
        .map(key => `${table} foreign key ${key.from} -> ${key.table}.${key.to}`),
      ...(client.pragma(`index_list(${table})`) as { name: string, unique: number, origin: string }[])
        .map(index => `${table} index ${index.name} unique=${index.unique} origin=${index.origin} on ${(client.pragma(`index_info(${index.name})`) as { name: string }[]).map(column => column.name).join(',')}`),
    ])
  }

  function rowsOf(db: ReturnType<typeof openSqlite>, table: string, columns = '*'): unknown[] {
    return db.$client.prepare(`select ${columns} from ${table} order by rowid`).all()
  }

  /** A database file at the last migration before the spaces, which holds {@link rowsBeforeSpaces}. */
  function databaseBeforeSpaces() {
    const db = openSqlite(join(dir, 'slides.db'))
    const before = migrationsBefore(MIGRATIONS_DIR, tag)
    migrateSqliteFolder(db, { migrationsFolder: before })
    rmSync(before, { recursive: true })
    for (const statement of rowsBeforeSpaces('1700000000', '1', `x'010203'`))
      db.$client.exec(statement)
    return db
  }

  it('keeps every row in space 1 with its content, and every column, key and index', async () => {
    const db = databaseBeforeSpaces()
    const columns = Object.fromEntries(TABLES_BEFORE_SPACES.map(table => [table, (db.$client.pragma(`table_info(${table})`) as { name: string }[]).map(column => `"${column.name}"`).join(', ')]))
    const rows = Object.fromEntries(TABLES_BEFORE_SPACES.map(table => [table, rowsOf(db, table)]))
    const before = structure(db)

    migrateSqlite(db)

    expect(existsSync(join(dir, 'slides.db.migration-trial'))).toBe(false)
    expect(structure(db)).toEqual(expect.arrayContaining(before))
    for (const table of TABLES_BEFORE_SPACES)
      expect(rowsOf(db, table, columns[table]), table).toEqual(rows[table])
    for (const table of SPACE_TABLES_BEFORE_SPACES)
      expect(rowsOf(db, table, 'space_id'), table).toEqual(rows[table]!.map(() => ({ space_id: 1 })))
    expect(rowsOf(db, 'spaces')).toEqual([{ id: 1, slug: 'default', name: 'Default' }])
    expect(rowsOf(db, 'space_members')).toEqual([
      { space_id: 1, user_id: 101, role: 'owner' },
      { space_id: 1, user_id: 202, role: 'editor' },
      { space_id: 1, user_id: 303, role: 'viewer' },
    ])
    await expectReadableInSpace(sqliteStoresInSpace(db, 1), createSqliteInstanceStores(db))
    db.$client.close()
  })

  it('copies a role written in users into the membership of space 1, and back, and removes it with the account', () => {
    const db = databaseBeforeSpaces()
    migrateSqlite(db)
    const role = () => db.$client.prepare('select role from users where id = 404').get()
    const membership = () => db.$client.prepare('select space_id, role from space_members where user_id = 404').all()

    db.$client.exec(ACCOUNT_WRITES_BEFORE_SPACES.createDave('0'))
    expect(membership()).toEqual([{ space_id: 1, role: 'editor' }])
    db.$client.exec(ACCOUNT_WRITES_BEFORE_SPACES.promoteDave)
    expect(membership()).toEqual([{ space_id: 1, role: 'owner' }])
    db.$client.exec(ACCOUNT_WRITES_BEFORE_SPACES.demoteDaveByMembership)
    expect(role()).toEqual({ role: 'viewer' })
    db.$client.exec(ACCOUNT_WRITES_BEFORE_SPACES.dropDaveMembership)
    expect(role()).toEqual({ role: 'viewer' })
    db.$client.exec(ACCOUNT_WRITES_BEFORE_SPACES.addDaveMembership)
    expect(role()).toEqual({ role: 'editor' })
    db.$client.exec(ACCOUNT_WRITES_BEFORE_SPACES.removeDave)
    expect(membership()).toEqual([])
    db.$client.close()
  })

  it('refuses a second space', () => {
    const db = databaseBeforeSpaces()
    migrateSqlite(db)
    expect(() => db.$client.exec(`INSERT INTO spaces (slug, name) VALUES ('other', 'Other')`)).toThrow('A SQLite database holds a single space')
    db.$client.close()
  })
})

describe('the migration that adds the spaces, on PostgreSQL', () => {
  const tag = '0005_spaces'
  const folder = join(process.cwd(), POSTGRES_MIGRATIONS)
  let connection: Awaited<ReturnType<typeof openPglite>>

  beforeEach(async () => {
    connection = await openPglite()
    const before = migrationsBefore(folder, tag)
    await migratePgliteFolder(connection.db, { migrationsFolder: before })
    rmSync(before, { recursive: true })
    for (const statement of rowsBeforeSpaces(`'2023-11-14T22:13:20Z'`, 'true', `'\\x010203'`))
      await connection.db.execute(sql.raw(statement))
  }, PGLITE_TIMEOUT)

  afterEach(() => connection.close(), PGLITE_TIMEOUT)

  async function rowsOf<T = Record<string, unknown>>(statement: string): Promise<T[]> {
    return ((await connection.db.execute(sql.raw(statement))) as unknown as { rows: T[] }).rows
  }

  /** The columns, constraints and indexes of the public schema. */
  async function structure(): Promise<unknown[]> {
    return [
      ...await rowsOf(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public'`),
      ...await rowsOf(`select conrelid::regclass::text as table_name, conname, pg_get_constraintdef(oid) as definition from pg_constraint where connamespace = 'public'::regnamespace`),
      ...await rowsOf(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public'`),
    ]
  }

  it('keeps every row in space 1 with its content, and every column, key and index', async () => {
    const columns = Object.fromEntries(await Promise.all(TABLES_BEFORE_SPACES.map(async table => [table, (await rowsOf<{ name: string }>(`select column_name as name from information_schema.columns where table_schema = 'public' and table_name = '${table}' order by ordinal_position`)).map(column => `"${column.name}"`).join(', ')])))
    const rows = Object.fromEntries(await Promise.all(TABLES_BEFORE_SPACES.map(async table => [table, await rowsOf(`select ${columns[table]} from ${table} order by 1, 2`)])))
    const before = await structure()

    await connection.migrate()

    expect(await structure()).toEqual(expect.arrayContaining(before))
    for (const table of TABLES_BEFORE_SPACES)
      expect(await rowsOf(`select ${columns[table]} from ${table} order by 1, 2`), table).toEqual(rows[table])
    for (const table of SPACE_TABLES_BEFORE_SPACES)
      expect(await rowsOf(`select space_id from ${table}`), table).toEqual(rows[table]!.map(() => ({ space_id: 1 })))
    expect(await rowsOf('select id, slug, name from spaces')).toEqual([{ id: 1, slug: 'default', name: 'Default' }])
    expect(await rowsOf(`select nextval(pg_get_serial_sequence('spaces', 'id')) as next`)).toEqual([{ next: 2 }])
    expect(await rowsOf('select space_id, user_id, role from space_members order by user_id')).toEqual([
      { space_id: 1, user_id: 101, role: 'owner' },
      { space_id: 1, user_id: 202, role: 'editor' },
      { space_id: 1, user_id: 303, role: 'viewer' },
    ])
    await expectReadableInSpace(postgresStoresInSpace(connection.db, 1), connection.instance)
  }, PGLITE_TIMEOUT)

  it('copies a role written in users into the membership of space 1, and back, and removes it with the account', async () => {
    await connection.migrate()
    const role = () => rowsOf('select role from users where id = 404')
    const membership = () => rowsOf('select space_id, role from space_members where user_id = 404')

    await rowsOf(ACCOUNT_WRITES_BEFORE_SPACES.createDave('now()'))
    expect(await membership()).toEqual([{ space_id: 1, role: 'editor' }])
    await rowsOf(ACCOUNT_WRITES_BEFORE_SPACES.promoteDave)
    expect(await membership()).toEqual([{ space_id: 1, role: 'owner' }])
    await rowsOf(ACCOUNT_WRITES_BEFORE_SPACES.demoteDaveByMembership)
    expect(await role()).toEqual([{ role: 'viewer' }])
    await rowsOf(ACCOUNT_WRITES_BEFORE_SPACES.dropDaveMembership)
    expect(await role()).toEqual([{ role: 'viewer' }])
    await rowsOf(ACCOUNT_WRITES_BEFORE_SPACES.addDaveMembership)
    expect(await role()).toEqual([{ role: 'editor' }])
    await rowsOf(ACCOUNT_WRITES_BEFORE_SPACES.removeDave)
    expect(await membership()).toEqual([])
  }, PGLITE_TIMEOUT)
})

describe('a SQLite migration tried on a copy', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'slides-trial-'))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  })

  /** A checkout whose migrations folder ends with one that deletes the decks, which their versions name. */
  function checkoutWithBreakingMigration(): string {
    const root = join(dir, 'checkout')
    const folder = join(root, REPOSITORY_MIGRATIONS)
    cpSync(MIGRATIONS_DIR, folder, { recursive: true })
    const journal = JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf-8')) as { entries: { idx: number, when: number }[] }
    const last = journal.entries.at(-1)!
    journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag: '9999_delete_decks' } as typeof last)
    writeFileSync(join(folder, 'meta/_journal.json'), JSON.stringify(journal))
    writeFileSync(join(folder, '9999_delete_decks.sql'), 'DELETE FROM `decks`;')
    return root
  }

  it('leaves the database as it was when the migration leaves a foreign key that names no row', async () => {
    const path = join(dir, 'slides.db')
    const db = openSqlite(path)
    migrateSqlite(db)
    await sqliteStoresInSpace(db, 1).content.writer.save({ slug: 'deck', raw: '# One', actor: 'alice', accessFromText: true })
    const contents = () => ({
      decks: db.$client.prepare('select * from decks').all(),
      versions: db.$client.prepare('select * from deck_versions').all(),
      migrations: db.$client.prepare('select * from __drizzle_migrations').all(),
      schema: db.$client.prepare('select * from sqlite_master').all(),
    })
    const before = contents()
    vi.spyOn(process, 'cwd').mockReturnValue(checkoutWithBreakingMigration())

    expect(() => migrateSqlite(db)).toThrow(/^The migrations failed on a copy of the database, which stays as it was: The migrations left foreign keys that name no row/)

    expect(contents()).toEqual(before)
    expect(existsSync(`${path}.migration-trial`)).toBe(false)
    db.$client.close()
  })
})

describe('the migrations that need the one before them deployed alone', () => {
  const STEPS_MODULE = '../../layers/studio/server/db/migration-steps'

  afterEach(() => {
    vi.doUnmock(STEPS_MODULE)
    vi.resetModules()
  })

  /** The adapters, loaded with `steps` in place of `MIGRATION_STEPS`. */
  async function adaptersWithSteps(steps: { postgres: string[], sqlite: string[] }) {
    vi.resetModules()
    vi.doMock(STEPS_MODULE, async original => ({ ...await original<object>(), MIGRATION_STEPS: steps }))
    return {
      sqlite: await import('../../layers/studio/server/db/sqlite/index'),
      postgres: await import('../../layers/studio/server/db/postgres/index'),
    }
  }

  const journalLength = (folder: string) => (JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf-8')) as { entries: unknown[] }).entries.length

  it('on SQLite, refuse a step and the migration before it on a database that has recorded a migration, and apply them on a new one', async () => {
    const { sqlite } = await adaptersWithSteps({ postgres: [], sqlite: ['0023_spaces'] })
    const recorded = (db: ReturnType<typeof sqlite.openSqlite>) => (db.$client.prepare('select count(*) as n from __drizzle_migrations').get() as { n: number }).n

    const behind = sqlite.openSqlite(':memory:')
    const before = migrationsBefore(MIGRATIONS_DIR, '0022')
    migrateSqliteFolder(behind, { migrationsFolder: before })
    rmSync(before, { recursive: true })
    expect(() => sqlite.migrateSqlite(behind)).toThrow('The migration 0023_spaces needs 0022_comments deployed alone first: start once on the version that precedes it, then on this one.')
    expect(recorded(behind)).toBe(22)

    const oneBehind = sqlite.openSqlite(':memory:')
    const upTo = migrationsBefore(MIGRATIONS_DIR, '0023')
    migrateSqliteFolder(oneBehind, { migrationsFolder: upTo })
    rmSync(upTo, { recursive: true })
    sqlite.migrateSqlite(oneBehind)
    expect(recorded(oneBehind)).toBe(journalLength(MIGRATIONS_DIR))

    const fresh = sqlite.openSqlite(':memory:')
    sqlite.migrateSqlite(fresh)
    expect(recorded(fresh)).toBe(journalLength(MIGRATIONS_DIR))
  })

  it('on PostgreSQL, refuse a step and the migration before it on a database that has recorded a migration, and apply them on a new one', async () => {
    const { postgres } = await adaptersWithSteps({ postgres: ['0005_spaces'], sqlite: [] })
    const folder = join(process.cwd(), POSTGRES_MIGRATIONS)
    const recorded = async (connection: Awaited<ReturnType<typeof postgres.openPglite>>) =>
      ((await connection.db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`)) as unknown as { rows: { n: number }[] }).rows[0]!.n

    const behind = await postgres.openPglite()
    const before = migrationsBefore(folder, '0004')
    await migratePgliteFolder(behind.db, { migrationsFolder: before })
    rmSync(before, { recursive: true })
    await expect(behind.migrate()).rejects.toThrow('The migration 0005_spaces needs 0004_comments deployed alone first')
    expect(await recorded(behind)).toBe(4)
    await behind.close()

    const fresh = await postgres.openPglite()
    await fresh.migrate()
    expect(await recorded(fresh)).toBe(journalLength(folder))
    await fresh.close()
  }, PGLITE_TIMEOUT)
})
