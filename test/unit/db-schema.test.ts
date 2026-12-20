import { beforeEach, describe, expect, it } from 'vitest'
import * as pgSchema from '../../layers/studio/server/db/postgres/schema'
import * as sqliteSchema from '../../layers/studio/server/db/sqlite/schema'
import { freshSqlite, NOW, seedDeck, seedUser, sqliteRows } from './helpers/adapters'

// Constraints the migrations must define: the stores rely on them rather than
// re-checking in code.
describe('db schema', () => {
  let rows: ReturnType<typeof sqliteRows>

  beforeEach(() => {
    rows = sqliteRows(freshSqlite())
  })

  it('defaults fail closed: a deck is private, live and unpublished', async () => {
    await seedDeck(rows, 'd')
    expect((await rows.select('decks', { slug: 'd' }))[0]).toMatchObject({
      status: 'private',
      lifecycle: 'live',
      publishedVersionId: null,
    })
  })

  it('rejects a version or a historical alias for an unknown deck (fk)', async () => {
    await expect(
      rows.insert('deckVersions', { deckSlug: 'ghost', raw: 'x', publishedBy: 'x', publishedAt: NOW }),
    ).rejects.toThrow(/FOREIGN KEY/i)
    await expect(
      rows.insert('deckAliases', { alias: 'x', deckSlug: 'ghost' }),
    ).rejects.toThrow(/FOREIGN KEY/i)
  })

  it('enforces unique logins', async () => {
    await seedUser(rows, 1, 'alice')
    await expect(seedUser(rows, 2, 'alice')).rejects.toThrow(/UNIQUE/i)
  })

  it('allows one grant per deck and user (composite pk)', async () => {
    await seedDeck(rows, 'd')
    await seedUser(rows, 1, 'alice')
    await rows.insert('deckPermissions', { deckSlug: 'd', userId: 1, role: 'viewer', grantedBy: 'lucas', createdAt: NOW })
    await expect(
      rows.insert('deckPermissions', { deckSlug: 'd', userId: 1, role: 'editor', grantedBy: 'lucas', createdAt: NOW }),
    ).rejects.toThrow(/UNIQUE|PRIMARY/i)
  })
})

// The role of an account is its membership of a space. The `role` column of
// `users` stays in the database for a server of a previous version, which the
// triggers of the migration serve: a schema that declared it would make every
// insert and select of the accounts name it.
describe.each([
  { name: 'postgres', users: pgSchema.users },
  { name: 'sqlite', users: sqliteSchema.users },
])('the $name schema', ({ users }) => {
  it('declares no role on the accounts', () => {
    // A drizzle table holds its columns as its own properties.
    expect(Object.values(users).map(column => (column as { name: string }).name)).toEqual(expect.arrayContaining(['id', 'login']))
    expect(Object.values(users).map(column => (column as { name: string }).name)).not.toContain('role')
  })
})
