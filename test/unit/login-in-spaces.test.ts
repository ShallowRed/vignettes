import type { SpaceStores } from '../../layers/studio/server/db/ports'
import { readFileSync } from 'node:fs'
import process from 'node:process'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { currentSpace, withSpace } from '../../layers/studio/server/utils/space'
import { joinAtLogin, joinFirstSpace } from '../../layers/studio/server/utils/users'
import { ADAPTERS, useAdapter } from './helpers/adapters'

// A login, and a session of the tools of the instance, asked under the address
// of a second space, on PostgreSQL, the one database that takes a second space.
const fixture = vi.hoisted(() => ({ inSpace: undefined as unknown as (space: number) => SpaceStores }))
vi.mock('../../layers/studio/server/utils/db', () => ({ useStores: () => fixture.inSpace(currentSpace()) }))

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
let second: number

beforeAll(() => {
  process.env.NUXT_SPACE_ADDRESSES = '1'
})
beforeEach(async () => {
  fixture.inSpace = db.inSpace
  second = await db.addSpace()
  for (const [id, login] of [[5, 'eve'], [6, 'dev']] as const)
    await db.instance.accounts.upsertOnLogin({ id, login })
})
afterAll(() => {
  delete process.env.NUXT_SPACE_ADDRESSES
})

describe('a login and a session of the tools, under the address of a second space', () => {
  it('give their roles in the first space, whatever space the address names', async () => {
    await expect(withSpace(second, () => joinAtLogin({ id: 5 }, 'owner'))).resolves.toBe('owner')
    await expect(withSpace(second, () => joinFirstSpace({ id: 6 }, 'viewer'))).resolves.toBe('viewer')
    for (const id of [5, 6]) {
      await expect(db.inSpace(1).members.roleOf(id)).resolves.not.toBeNull()
      await expect(db.inSpace(second).members.roleOf(id)).resolves.toBeNull()
    }
  })

  it('read the role of the first space for a login without a role of the map', async () => {
    await db.inSpace(second).members.setRole(5, 'owner')
    await expect(withSpace(second, () => joinAtLogin({ id: 5 }, 'viewer'))).resolves.toBe('anonymous')
  })
})

describe('the statements of docs/deploy-scalingo.md that give the instance an owner again', () => {
  const guide = readFileSync(new URL('../../docs/deploy-scalingo.md', import.meta.url), 'utf8')
  const statements = guide.split('### Give the instance an owner again')[1]!.match(/```sql\n([\s\S]*?)```/)![1]!

  it.each([
    ['is not a member of the space', undefined],
    ['is a viewer of the space', 'viewer'],
  ] as const)('make an account that %s its owner', async (_, role) => {
    if (role)
      await db.inSpace(1).members.setRole(5, role)
    for (const statement of statements.replace('<login>', 'eve').split(';').filter(text => text.trim()))
      await db.execute(statement)
    await expect(db.inSpace(1).members.roleOf(5)).resolves.toBe('owner')
    await expect(db.inSpace(1).members.roleOf(6)).resolves.toBeNull()
    await expect(db.inSpace(second).members.roleOf(5)).resolves.toBeNull()
  })
})
