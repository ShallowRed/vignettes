import type { PostgresDb } from '../../layers/studio/server/db/postgres/index'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGLITE_APP_ROLE, postgresInstanceStores, SPACE_TABLES } from '../../layers/studio/server/db/postgres/index'
import * as pgSchema from '../../layers/studio/server/db/postgres/schema'
import { freshPglite, NOW, PGLITE_TIMEOUT, postgresRows } from './helpers/adapters'

async function rowsOf<T>(db: PostgresDb, statement: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db.execute(statement)) as unknown as { rows: T[] }).rows
}

describe('the row security of the spaces on PostgreSQL', () => {
  let database: Awaited<ReturnType<typeof freshPglite>>
  const db = () => database.db

  beforeAll(async () => {
    database = await freshPglite()
    await db().execute(sql`reset role`)
    await db().insert(pgSchema.spaces).values({ id: 2, slug: 'second', name: 'Second' })
    await db().execute(sql.raw(`set role ${PGLITE_APP_ROLE}`))
  }, PGLITE_TIMEOUT)

  afterAll(() => database.close(), PGLITE_TIMEOUT)

  it('runs the tests under a role that the policies hold', async () => {
    const [role] = await rowsOf<{ name: string, superuser: boolean, bypass: boolean }>(db(), sql`select rolname as name, rolsuper as superuser, rolbypassrls as bypass from pg_roles where rolname = current_user`)
    expect(role).toEqual({ name: PGLITE_APP_ROLE, superuser: false, bypass: false })
  })

  it('opens a space without a change to the decks of another, even under a role that no policy holds', async () => {
    const { spaces } = postgresInstanceStores(db())
    for (const spaceId of [1, 2])
      await database.inSpace(spaceId).content.writer.save({ slug: 'talk', raw: '# Talk', actor: 'unknown', accessFromText: true })
    await db().execute(sql`reset role`)
    try {
      await db().update(pgSchema.decks).set({ status: 'semi-private', accessPasswordHash: 'hash', managed: false })
      await spaces.setPublishes(2, true)
      const rows = await db().select().from(pgSchema.decks)
      expect(rows.map(row => [row.spaceId, row.status, row.accessPasswordHash, row.managed]).toSorted()).toEqual([[1, 'semi-private', 'hash', false], [2, 'private', null, true]])
      await db().execute(sql`truncate decks cascade`)
    }
    finally {
      await db().execute(sql.raw(`set role ${PGLITE_APP_ROLE}`))
    }
  })

  it.each(SPACE_TABLES)('enables and forces the policies of %s, on the space setting', async (table) => {
    const [state] = await rowsOf<{ enabled: boolean, forced: boolean }>(db(), sql`select relrowsecurity as enabled, relforcerowsecurity as forced from pg_class where oid = ${table}::regclass`)
    expect(state).toEqual({ enabled: true, forced: true })
    const policies = await rowsOf<{ name: string, qual: string, check: string }>(db(), sql`select policyname as name, qual, with_check as check from pg_policies where schemaname = 'public' and tablename = ${table} order by policyname desc`)
    // An account reads its own memberships too (`space-store.test.ts`).
    expect(policies.map(policy => policy.name)).toEqual(table === 'space_members' ? ['space_isolation', 'own_memberships'] : ['space_isolation'])
    expect(policies[0]!.qual).toMatch(/^\(space_id = \(NULLIF\(current_setting\('vignettes\.space'::text, true\), ''::text\)\)::integer\)$/)
    expect(policies[0]!.check).toBe(policies[0]!.qual)
  })

  it('shows a row to its space only, and refuses a row of another space', async () => {
    const first = postgresRows(db(), 1)
    const second = postgresRows(db(), 2)
    await second.insert('decks', { slug: 'second-deck', title: 'Second', createdAt: NOW, updatedAt: NOW })

    expect((await second.select('decks')).map(row => [row.slug, row.spaceId])).toEqual([['second-deck', 2]])
    expect(await first.select('decks')).toEqual([])
    expect(await rowsOf(db(), sql`select slug from decks`)).toEqual([])
    await expect(first.insert('decks', { slug: 'stray', title: 'Stray', spaceId: 2, createdAt: NOW, updatedAt: NOW })).rejects.toThrow()
    await expect(db().insert(pgSchema.decks).values({ slug: 'outside', title: 'Outside', createdAt: NOW, updatedAt: NOW })).rejects.toThrow()
  })
})
