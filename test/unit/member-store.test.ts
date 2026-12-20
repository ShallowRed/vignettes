import { describe, expect, it } from 'vitest'
import { ADAPTERS, seedUser, useAdapter } from './helpers/adapters'

describe.each(ADAPTERS)('member store ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const store = () => db.stores.members
  const account = (id: number, login: string) => db.instance.accounts.upsertOnLogin({ id, login })

  it('gives no role to an account that is not a member', async () => {
    await account(1, 'alice')
    await expect(store().roleOf(1)).resolves.toBeNull()
    expect(await store().list()).toEqual([])
  })

  it('adds a member with its role, and keeps the role of a member', async () => {
    await account(1, 'alice')
    await expect(store().join(1, 'editor')).resolves.toBe('editor')
    // A later login with a stale env map must not restore or change a role.
    await expect(store().join(1, 'owner')).resolves.toBe('editor')
    await expect(store().roleOf(1)).resolves.toBe('editor')
  })

  it('sets the role of a member, and of an account that is not one', async () => {
    await account(1, 'alice')
    await store().setRole(1, 'owner')
    await store().setRole(1, 'viewer')
    await expect(store().roleOf(1)).resolves.toBe('viewer')
  })

  it('lists the members by login, with their account and role', async () => {
    await seedUser(db.rows, 2, 'bob', { role: 'owner', name: 'Bob' })
    await seedUser(db.rows, 1, 'alice', { role: 'editor' })
    await account(3, 'carol')
    expect(await store().list()).toEqual([
      expect.objectContaining({ id: 1, login: 'alice', role: 'editor', invited: false }),
      expect.objectContaining({ id: 2, login: 'bob', name: 'Bob', role: 'owner' }),
    ])
  })

  it('flags an invited member', async () => {
    const invited = await db.instance.accounts.invite({ provider: 'google', handle: 'dave@example.com' })
    await store().join(invited.id, 'viewer')
    expect(await store().list()).toEqual([expect.objectContaining({ login: 'dave@example.com', role: 'viewer', invited: true })])
  })

  it('degrades an invalid stored role to viewer', async () => {
    await seedUser(db.rows, 1, 'alice', { role: 'owner' })
    await db.rows.update('spaceMembers', { role: 'superadmin' }, { userId: 1 })
    await expect(store().roleOf(1)).resolves.toBe('viewer')
  })

  it('reads a stored anonymous role as no membership', async () => {
    await seedUser(db.rows, 1, 'alice', { role: 'owner' })
    await db.rows.update('spaceMembers', { role: 'anonymous' }, { userId: 1 })
    await expect(store().roleOf(1)).resolves.toBeNull()
    expect(await store().list()).toEqual([])
    await expect(store().join(1, 'editor')).resolves.toBe('editor')
  })
})

describe('member store (pglite), an account member of one of two spaces', () => {
  const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)

  it('holds a role in its space and none in the other', async () => {
    const second = db.inSpace(await db.addSpace())
    await db.instance.accounts.upsertOnLogin({ id: 1, login: 'alice' })
    await second.members.setRole(1, 'owner')
    await expect(second.members.roleOf(1)).resolves.toBe('owner')
    await expect(db.stores.members.roleOf(1)).resolves.toBeNull()
    expect(await db.stores.members.list()).toEqual([])
    await expect(db.stores.members.join(1, 'viewer')).resolves.toBe('viewer')
    await expect(second.members.roleOf(1)).resolves.toBe('owner')
  })
})
