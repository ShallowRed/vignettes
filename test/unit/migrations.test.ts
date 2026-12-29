import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import type { PostgresDb } from '../../layers/studio/server/db/postgres/index'
import type { Rows } from './helpers/adapters'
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
import { enterSpace, openPglite, MIGRATIONS_DIR as POSTGRES_MIGRATIONS, postgresInstanceStores, SPACE_TABLES } from '../../layers/studio/server/db/postgres/index'
import * as pgSchema from '../../layers/studio/server/db/postgres/schema'
import { createSqliteInstanceStores, migrateSqlite, openSqlite, MIGRATIONS_DIR as REPOSITORY_MIGRATIONS, sqliteStoresInSpace } from '../../layers/studio/server/db/sqlite/index'
import { freshSqlite, PGLITE_TIMEOUT, postgresRows, sqliteRows } from './helpers/adapters'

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

/**
 * Runs `work` as the version of the repository whose migrations stop before
 * `tag`: the adapters read their folder from the working directory.
 */
async function atVersionBefore(folder: string, tag: string, work: () => void | Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'slides-checkout-'))
  const before = migrationsBefore(join(process.cwd(), folder), tag)
  cpSync(before, join(root, folder), { recursive: true })
  rmSync(before, { recursive: true })
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
  try {
    await work()
  }
  finally {
    cwd.mockRestore()
    rmSync(root, { recursive: true })
  }
}

/** The migrations that need the one before them deployed alone (`MIGRATION_STEPS`). */
const SQLITE_ISOLATION = '0024_space_isolation'
const POSTGRES_ISOLATION = '0006_space_isolation'

/** Starts a server of the version that adds the spaces on `db`, then one of this version. */
async function migrateSqliteInTwoStarts(db: ReturnType<typeof openSqlite>): Promise<void> {
  await atVersionBefore(REPOSITORY_MIGRATIONS, SQLITE_ISOLATION, () => migrateSqlite(db))
  migrateSqlite(db)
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
    await migrateSqliteInTwoStarts(db)
    const stores = sqliteStoresInSpace(db, 1)
    const { accounts } = createSqliteInstanceStores(db)

    expect(db.$client.pragma('foreign_keys', { simple: true })).toBe(1)
    expect((await stores.members.list()).map(account => account.id)).toEqual([101, 202])
    expect((await stores.deckGrants.listForDeck('deck')).map(grant => grant.userId)).toEqual([202])
    await expect(accounts.getAccount(101)).resolves.toEqual({ login: 'alice', sessionVersion: 0, suspension: null, closing: null })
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

/**
 * The rows an instance holds before the spaces, in the columns its tables had
 * then: one row at least gives each column a value other than its default. The
 * deck and its folder are in the trash.
 */
function rowsBeforeSpaces(at: string, yes: string, bytes: string): string[] {
  return [
    `INSERT INTO users (id, provider, provider_id, login, name, avatar_url, role, created_at, last_login_at, session_version) VALUES (101, 'github', '101', 'alice', 'Alice', 'https://example.org/alice.png', 'owner', ${at}, ${at}, 3), (202, 'github', '202', 'bob', NULL, NULL, 'editor', ${at}, ${at}, 0), (303, 'google', '303', 'carol', NULL, NULL, 'viewer', ${at}, ${at}, 0)`,
    `INSERT INTO projects (slug, title, "order", color, icon, deleted_at, created_at, updated_at) VALUES ('atelier', 'Atelier', 2, 'blue', 'rocket', ${at}, ${at}, ${at})`,
    `INSERT INTO decks (slug, alias, title, status, lifecycle, unlisted, project, theme, access_password_hash, frozen_bundle, family, variant_label, superseded_by, published_version_id, managed, deleted_at, created_at, updated_at) VALUES ('deck', 'old-deck', 'Deck', 'protected', 'archived', ${yes}, 'atelier', 'dsfr', 'password-hash', 'deck-bundle', 'talks', 'Short', 'next-deck', 1, ${yes}, ${at}, ${at}, ${at})`,
    `INSERT INTO deck_versions (id, deck_slug, raw, published_by, published_at) VALUES (1, 'deck', '# One', 'alice', ${at})`,
    `INSERT INTO deck_draft_snapshots (id, deck_slug, raw, authors, label, created_at) VALUES (1, 'deck', '# Snapshot', '["alice"]', 'Before the talk', ${at})`,
    `INSERT INTO deck_drafts (deck_slug, ydoc, updated_at) VALUES ('deck', ${bytes}, ${at})`,
    `INSERT INTO deck_aliases (alias, deck_slug) VALUES ('older-deck', 'deck')`,
    `INSERT INTO deck_permissions (deck_slug, user_id, role, granted_by, created_at, expires_at) VALUES ('deck', 303, 'editor', 'alice', ${at}, ${at})`,
    `INSERT INTO project_permissions (project_slug, user_id, role, granted_by, created_at, expires_at) VALUES ('atelier', 202, 'viewer', 'alice', ${at}, ${at})`,
    `INSERT INTO deck_media (media_name, deck_slug, origin, created_at) VALUES ('image.png', 'deck', ${yes}, ${at})`,
    `INSERT INTO comment_threads (id, deck_slug, version_id, version_number, slide_index_h, slide_index_v, slide_slug, slide_title, frame_index, frame_kind, frame_src, frame_label, x_ratio, y_ratio, status, author_user_id, author_login, resolved_by_user_id, resolved_by_login, resolved_at, created_at, updated_at) VALUES (1, 'deck', 1, 1, 4, 2, 'intro', 'Intro', 1, 'story', 'https://example.org/story', 'Button', 0.25, 0.75, 'resolved', 202, 'bob', 101, 'alice', ${at}, ${at}, ${at})`,
    `INSERT INTO comment_messages (id, thread_id, body, author_user_id, author_login, created_at, updated_at, edited_at) VALUES (1, 1, 'Hello', 202, 'bob', ${at}, ${at}, ${at})`,
    `INSERT INTO personal_tokens (id, user_id, name, token_hash, prefix, scope, created_at, expires_at, last_used_at, revoked_at) VALUES (1, 101, 'CLI', 'hash', 'vgt_00000000', 'write', ${at}, ${at}, ${at}, ${at})`,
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
    { login: 'alice', sessionVersion: 3, suspension: null, closing: null },
    { login: 'bob', sessionVersion: 0, suspension: null, closing: null },
    { login: 'carol', sessionVersion: 0, suspension: null, closing: null },
  ])
  expect(await Promise.all([101, 202, 303].map(id => stores.members.roleOf(id)))).toEqual(['owner', 'editor', 'viewer'])
}

/** Rows of a deck by authors of every kind, one account with the login of a script. */
function rowsByAuthors(at: string): string[] {
  return [
    `INSERT INTO users (id, provider, provider_id, login, role, created_at, last_login_at) VALUES (505, 'github', '505', 'content-push', 'viewer', ${at}, ${at})`,
    `INSERT INTO deck_versions (id, deck_slug, raw, published_by, published_at) VALUES (2, 'deck', '# Two', 'content-push', ${at}), (3, 'deck', '# Three', 'gone', ${at})`,
    `INSERT INTO deck_draft_snapshots (id, deck_slug, raw, authors, created_at) VALUES (2, 'deck', '# Four', '["carol", "gone", "content-push", "alice"]', ${at}), (3, 'deck', '# None', '[]', ${at})`,
  ]
}

/** Rows of a second space, which bob signs. */
const ROWS_OF_SECOND_SPACE = [
  `INSERT INTO projects (slug, title, created_at, updated_at) VALUES ('atelier', 'Atelier', now(), now())`,
  `INSERT INTO decks (slug, title, created_at, updated_at) VALUES ('deck', 'Deck', now(), now())`,
  `INSERT INTO deck_versions (id, deck_slug, raw, published_by, published_at) VALUES (12, 'deck', '# Two', 'bob', now())`,
  `INSERT INTO deck_draft_snapshots (id, deck_slug, raw, authors, created_at) VALUES (12, 'deck', '# Two', '["bob", "alice"]', now())`,
  `INSERT INTO deck_permissions (deck_slug, user_id, role, granted_by, created_at) VALUES ('deck', 303, 'editor', 'bob', now())`,
  `INSERT INTO project_permissions (project_slug, user_id, role, granted_by, created_at) VALUES ('atelier', 303, 'viewer', 'bob', now())`,
]

/** What the migrations write beside the authors of {@link rowsBeforeSpaces} and {@link rowsByAuthors}. */
async function expectAuthorIds(rows: Rows): Promise<void> {
  expect((await rows.select('deckVersions')).map(row => row.publishedById)).toEqual([101, null, null])
  expect((await rows.select('deckDraftSnapshots')).map(row => row.authorIds)).toEqual([[101], [303, null, null, 101], []])
  expect((await rows.select('deckPermissions')).map(row => row.grantedById)).toEqual([101])
  expect((await rows.select('projectPermissions')).map(row => row.grantedById)).toEqual([101])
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

describe('the migrations of the spaces, on SQLite', () => {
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

  /** The same database, once a server of the version that adds the spaces has started on it. */
  async function databaseWithSpaces() {
    const db = databaseBeforeSpaces()
    await atVersionBefore(REPOSITORY_MIGRATIONS, SQLITE_ISOLATION, () => migrateSqlite(db))
    return db
  }

  it('start from rows that fill every column with a value other than its default', () => {
    const db = databaseBeforeSpaces()
    const unfilled = TABLES_BEFORE_SPACES.flatMap(table => (db.$client.pragma(`table_info(${table})`) as { name: string, dflt_value: string | null }[])
      .filter(({ name, dflt_value }) => db.$client.prepare(`select 1 from ${table} where "${name}" is not null and "${name}" is not ${dflt_value}`).get() === undefined)
      .map(({ name }) => `${table}.${name}`))
    expect(unfilled).toEqual([])
    db.$client.close()
  })

  it('add them, keeping every row in space 1 with its content, and every column, key and index', async () => {
    const db = databaseBeforeSpaces()
    const columns = Object.fromEntries(TABLES_BEFORE_SPACES.map(table => [table, (db.$client.pragma(`table_info(${table})`) as { name: string }[]).map(column => `"${column.name}"`).join(', ')]))
    const rows = Object.fromEntries(TABLES_BEFORE_SPACES.map(table => [table, rowsOf(db, table)]))
    const before = structure(db)

    await atVersionBefore(REPOSITORY_MIGRATIONS, SQLITE_ISOLATION, () => migrateSqlite(db))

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
    db.$client.close()
  })

  it('copy a role written in users into the membership of space 1, and back, and remove it with the account, until the isolation', async () => {
    const db = await databaseWithSpaces()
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

  it('isolate them, keeping every row and every id given, without the role of the accounts', async () => {
    const db = await databaseWithSpaces()
    // Ids given to rows since removed.
    db.$client.exec(`UPDATE sqlite_sequence SET seq = seq + 40 WHERE name <> 'spaces'`)
    const tables = [...TABLES_BEFORE_SPACES, 'spaces', 'space_members']
    const columns = Object.fromEntries(tables.map(table => [table, (db.$client.pragma(`table_info(${table})`) as { name: string }[]).filter(column => table !== 'users' || column.name !== 'role').map(column => `"${column.name}"`).join(', ')]))
    const rows = Object.fromEntries(tables.map(table => [table, rowsOf(db, table, columns[table])]))
    const sequences = () => db.$client.prepare('select name, seq from sqlite_sequence order by name').all()
    const given = sequences()

    migrateSqlite(db)

    for (const table of tables)
      expect(rowsOf(db, table, columns[table]), table).toEqual(rows[table])
    expect(sequences()).toEqual(given)
    expect(rowsOf(db, 'space_names', 'name, space_id')).toEqual([{ name: 'default', space_id: 1 }])
    expect(rowsOf(db, 'spaces', 'id, publishes')).toEqual([{ id: 1, publishes: 1 }])
    expect((db.$client.pragma('table_info(users)') as { name: string }[]).map(column => column.name)).not.toContain('role')
    expect(db.$client.prepare(`select name from sqlite_master where type = 'trigger'`).all()).toEqual([{ name: 'spaces_single_row' }])
    await expectReadableInSpace(sqliteStoresInSpace(db, 1), createSqliteInstanceStores(db))
    db.$client.close()
  })

  it('write the id of the account beside each author that has one', async () => {
    const db = databaseBeforeSpaces()
    for (const statement of rowsByAuthors('1700000000'))
      db.$client.exec(statement)
    await migrateSqliteInTwoStarts(db)
    await expectAuthorIds(sqliteRows(db))
    db.$client.close()
  })

  it('leave no key between two tables of a space without the space', async () => {
    const db = await databaseWithSpaces()
    migrateSqlite(db)
    for (const table of SPACE_TABLES) {
      const unique = (db.$client.pragma(`index_list(${table})`) as { name: string, unique: number }[]).filter(index => index.unique).map(index => (db.$client.pragma(`index_info(${index.name})`) as { name: string }[]).map(column => column.name))
      const references = Object.values(Object.groupBy(db.$client.pragma(`foreign_key_list(${table})`) as { id: number, table: string, from: string }[], key => key.id))
        .filter(keys => SPACE_TABLES.includes(keys![0]!.table))
        .map(keys => keys!.map(key => key.from))
      for (const columns of [...unique, ...references])
        expect(columns, table).toContain('space_id')
    }
    db.$client.close()
  })
})

/** Migrates a PostgreSQL database to the last migration before the spaces, and gives it {@link rowsBeforeSpaces}. */
async function fillPostgresBeforeSpaces(db: PostgresDb): Promise<void> {
  const before = migrationsBefore(join(process.cwd(), POSTGRES_MIGRATIONS), '0005_spaces')
  await migratePgliteFolder(db as Parameters<typeof migratePgliteFolder>[0], { migrationsFolder: before })
  rmSync(before, { recursive: true })
  for (const statement of rowsBeforeSpaces(`'2023-11-14T22:13:20Z'`, 'true', `'\\x010203'`))
    await db.execute(sql.raw(statement))
}

describe('the migrations of the spaces, on PostgreSQL', () => {
  let connection: Awaited<ReturnType<typeof openPglite>>

  beforeEach(async () => {
    connection = await openPglite()
    await fillPostgresBeforeSpaces(connection.db)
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

  /** Starts a server of the version that adds the spaces. */
  const addSpaces = () => atVersionBefore(POSTGRES_MIGRATIONS, POSTGRES_ISOLATION, () => connection.migrate())

  it('add them, keeping every row in space 1 with its content, and every column, key and index', async () => {
    const columns = Object.fromEntries(await Promise.all(TABLES_BEFORE_SPACES.map(async table => [table, (await rowsOf<{ name: string }>(`select column_name as name from information_schema.columns where table_schema = 'public' and table_name = '${table}' order by ordinal_position`)).map(column => `"${column.name}"`).join(', ')])))
    const rows = Object.fromEntries(await Promise.all(TABLES_BEFORE_SPACES.map(async table => [table, await rowsOf(`select ${columns[table]} from ${table} order by 1, 2`)])))
    const before = await structure()

    await addSpaces()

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
  }, PGLITE_TIMEOUT)

  it('isolate them, keeping every row, without the role of the accounts', async () => {
    await addSpaces()
    const tables = [...TABLES_BEFORE_SPACES, 'spaces', 'space_members']
    const columns = Object.fromEntries(await Promise.all(tables.map(async table => [table, (await rowsOf<{ name: string }>(`select column_name as name from information_schema.columns where table_schema = 'public' and table_name = '${table}' order by ordinal_position`)).filter(column => table !== 'users' || column.name !== 'role').map(column => `"${column.name}"`).join(', ')])))
    const contents = async () => Object.fromEntries(await Promise.all(tables.map(async table => [table, await rowsOf(`select ${columns[table]} from ${table} order by 1, 2`)])))
    const rows = await contents()

    await connection.migrate()

    // The setting stays for the session, whose transactions then see space 1.
    await rowsOf(`select set_config('vignettes.space', '1', false)`)
    expect(await contents()).toEqual(rows)
    expect(await rowsOf('select name, space_id from space_names')).toEqual([{ name: 'default', space_id: 1 }])
    expect(await rowsOf('select id, publishes from spaces')).toEqual([{ id: 1, publishes: true }])
    expect(await rowsOf(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'users' and column_name = 'role'`)).toEqual([])
    expect(await rowsOf(`select tgname from pg_trigger where not tgisinternal`)).toEqual([])
    expect(await rowsOf(`select proname from pg_proc where pronamespace = 'public'::regnamespace`)).toEqual([])
    await expectReadableInSpace(connection.inSpace(1), connection.instance)
  }, PGLITE_TIMEOUT)

  it('write the id of the account beside each author that has one', async () => {
    for (const statement of rowsByAuthors(`'2023-11-14T22:13:20Z'`))
      await rowsOf(statement)
    await addSpaces()
    await atVersionBefore(POSTGRES_MIGRATIONS, '0015_author_ids', () => connection.migrate())
    await rowsOf(`insert into spaces (id, slug, name) values (2, 'second', 'Second')`)
    await connection.db.transaction(async (tx) => {
      await tx.execute(enterSpace(2))
      for (const statement of ROWS_OF_SECOND_SPACE)
        await tx.execute(sql.raw(statement))
    })
    await connection.migrate()
    await expectAuthorIds(postgresRows(connection.db))
    const second = postgresRows(connection.db, 2)
    expect(await second.select('deckVersions')).toEqual([expect.objectContaining({ publishedBy: 'bob', publishedById: 202 })])
    expect(await second.select('deckDraftSnapshots')).toEqual([expect.objectContaining({ authorIds: [202, 101] })])
    expect(await second.select('deckPermissions')).toEqual([expect.objectContaining({ grantedById: 202 })])
    expect(await second.select('projectPermissions')).toEqual([expect.objectContaining({ grantedById: 202 })])
  }, PGLITE_TIMEOUT)

  it('leave no key between two tables of a space without the space', async () => {
    await addSpaces()
    await connection.migrate()
    const names = SPACE_TABLES.map(table => `'${table}'`).join(', ')
    const column = `array(select attname::text from unnest(key) as number join pg_attribute on attrelid = owner and attnum = number)`
    const keys = await rowsOf<{ name: string, columns: string[] }>(`
      select name, ${column} as columns from (
        select conname::text as name, conrelid as owner, conkey as key from pg_constraint
          where contype = 'f' and conrelid::regclass::text in (${names}) and confrelid::regclass::text in (${names})
        union all
        select indexrelid::regclass::text, indrelid, indkey::int2[] from pg_index
          where indisunique and indrelid::regclass::text in (${names})
      ) as keys`)
    // The id of a row is given by a sequence of the instance.
    expect(keys.filter(key => !key.columns.includes('space_id')).map(key => key.columns)).toEqual(Array.from({ length: 4 }, () => ['id']))
    expect(keys.length).toBeGreaterThan(SPACE_TABLES.length)
  }, PGLITE_TIMEOUT)

  it('copy a role written in users into the membership of space 1, and back, and remove it with the account, until the isolation', async () => {
    await addSpaces()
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

describe('a PGlite directory whose tables belong to the default role', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'slides-pglite-'))
  })

  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('takes the migrations of the spaces and keeps its rows', async () => {
    const path = join(dir, 'pglite')
    const client = await PGlite.create(path)
    await fillPostgresBeforeSpaces(drizzle({ client, schema: pgSchema }))
    await client.close()

    const connection = await openPglite(path)
    await atVersionBefore(POSTGRES_MIGRATIONS, POSTGRES_ISOLATION, () => connection.migrate())
    await connection.migrate()
    await expectReadableInSpace(connection.inSpace(1), connection.instance)
    await connection.close()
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
    await sqliteStoresInSpace(db, 1).content.writer.save({ slug: 'deck', raw: '# One', actor: 'unknown', accessFromText: true })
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
  const journalLength = (folder: string) => (JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf-8')) as { entries: unknown[] }).entries.length

  it('on SQLite, refuse a step and the migration before it on a database that has recorded a migration, and apply them on a new one', async () => {
    const recorded = (db: ReturnType<typeof openSqlite>) => (db.$client.prepare('select count(*) as n from __drizzle_migrations').get() as { n: number }).n

    const db = openSqlite(':memory:')
    await atVersionBefore(REPOSITORY_MIGRATIONS, '0023_spaces', () => migrateSqlite(db))
    expect(() => migrateSqlite(db)).toThrow('The migration 0024_space_isolation needs 0023_spaces deployed alone first: start once on the version that precedes it, then on this one.')
    expect(recorded(db)).toBe(23)

    await migrateSqliteInTwoStarts(db)
    expect(recorded(db)).toBe(journalLength(MIGRATIONS_DIR))

    const fresh = openSqlite(':memory:')
    migrateSqlite(fresh)
    expect(recorded(fresh)).toBe(journalLength(MIGRATIONS_DIR))
  })

  it('on PostgreSQL, refuse a step and the migration before it on a database that has recorded a migration, and apply them on a new one', async () => {
    const folder = join(process.cwd(), POSTGRES_MIGRATIONS)
    const recorded = async (connection: Awaited<ReturnType<typeof openPglite>>) =>
      ((await connection.db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`)) as unknown as { rows: { n: number }[] }).rows[0]!.n

    const behind = await openPglite()
    await atVersionBefore(POSTGRES_MIGRATIONS, '0005_spaces', () => behind.migrate())
    await expect(behind.migrate()).rejects.toThrow('The migration 0006_space_isolation needs 0005_spaces deployed alone first')
    expect(await recorded(behind)).toBe(5)
    await behind.close()

    const fresh = await openPglite()
    await fresh.migrate()
    expect(await recorded(fresh)).toBe(journalLength(folder))
    await fresh.close()
  }, PGLITE_TIMEOUT)
})
