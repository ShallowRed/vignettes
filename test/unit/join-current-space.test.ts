import type { SpaceStores } from '../../layers/studio/server/db/ports'
import { describe, expect, it, vi } from 'vitest'
import { openPglite } from '../../layers/studio/server/db/postgres/index'
import { createSqliteInstanceStores, migrateSqlite, openSqlite, sqliteStoresInSpace } from '../../layers/studio/server/db/sqlite/index'
import { joinCurrentSpace } from '../../layers/studio/server/utils/users'
import { PGLITE_TIMEOUT } from './helpers/adapters'

const current = vi.hoisted(() => ({ stores: undefined as SpaceStores | undefined }))
vi.mock('../../layers/studio/server/utils/db', () => ({ useStores: () => current.stores }))

// A database migrated without `space-isolation.sql` keeps the triggers of the
// migration that adds the spaces: inserting an account writes a viewer
// membership, and a membership change is copied into `users.role`.
describe('joinCurrentSpace on a database that keeps the triggers of the spaces migration', () => {
  it('on SQLite, gives a created account the role it joins with', async () => {
    const db = openSqlite(':memory:')
    migrateSqlite(db)
    current.stores = sqliteStoresInSpace(db, 1)
    const { id, created } = await createSqliteInstanceStores(db).accounts.upsertOAuthLogin({ provider: 'github', providerId: '1', login: 'ann' })

    await expect(joinCurrentSpace({ id, created }, 'owner')).resolves.toBe('owner')
    expect(db.$client.prepare('select role from space_members where user_id = ?').all(id)).toEqual([{ role: 'owner' }])
    expect(db.$client.prepare('select role from users where id = ?').all(id)).toEqual([{ role: 'owner' }])
    db.$client.close()
  })

  it('on PostgreSQL, gives a created account the role it joins with', async () => {
    const connection = await openPglite()
    try {
      await connection.migrate()
      current.stores = connection.inSpace(1)
      const { id, created } = await connection.instance.accounts.upsertOAuthLogin({ provider: 'github', providerId: '1', login: 'ann' })
      const rowsOf = async (statement: string) => (await connection.db.$client.query(statement, [id])).rows

      await expect(joinCurrentSpace({ id, created }, 'owner')).resolves.toBe('owner')
      expect(await rowsOf('select role from space_members where user_id = $1')).toEqual([{ role: 'owner' }])
      expect(await rowsOf('select role from users where id = $1')).toEqual([{ role: 'owner' }])
    }
    finally {
      await connection.close()
    }
  }, PGLITE_TIMEOUT)
})
