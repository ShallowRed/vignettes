import { beforeEach, describe, expect, it } from 'vitest'
import { LastOwnerError } from '../../layers/studio/server/db/ports'
import { ADAPTERS, seedDeck, seedUser, useAdapter } from './helpers/adapters'

const NOW = new Date('2026-12-21T10:00:00Z')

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
    await store().setRole(1, 'editor')
    await store().setRole(1, 'viewer')
    await expect(store().roleOf(1)).resolves.toBe('viewer')
  })

  describe('of an owner', () => {
    beforeEach(async () => {
      await seedUser(db.rows, 1, 'alice', { role: 'owner' })
      await seedUser(db.rows, 2, 'bob', { role: 'owner' })
    })

    it('leaves the role to a space that keeps another open owner', async () => {
      await store().setRole(1, 'viewer')
      await expect(store().roleOf(1)).resolves.toBe('viewer')
      await expect(store().setRole(2, 'editor')).rejects.toThrow(LastOwnerError)
      await expect(store().leave(2)).rejects.toThrow(LastOwnerError)
      await expect(store().roleOf(2)).resolves.toBe('owner')
      await store().setRole(2, 'owner')
      await store().leave(1)
      await expect(store().roleOf(1)).resolves.toBeNull()
    })

    it.each([
      ['suspended', () => db.instance.accounts.setSuspension(2, 'abus')],
      ['that has not opened the space', () => db.rows.update('spaceMembers', { invitedAs: 'bob' }, { userId: 2 })],
      ['that never logged in', () => db.rows.update('users', { providerId: 'invited:bob' }, { id: 2 })],
    ])('does not count another owner %s', async (_, close) => {
      await close()
      await expect(store().leave(1)).rejects.toThrow(LastOwnerError)
      await expect(store().setRole(1, 'viewer')).rejects.toThrow(LastOwnerError)
      await expect(store().roleOf(1)).resolves.toBe('owner')
    })

    it('lets another member leave a space without an open owner', async () => {
      await seedUser(db.rows, 3, 'carol', { role: 'viewer' })
      await db.instance.accounts.setSuspension(1, 'abus')
      await db.instance.accounts.setSuspension(2, 'abus')
      await store().leave(3)
      await expect(store().roleOf(3)).resolves.toBeNull()
    })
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

  it('takes a member out of the space with its grants, and keeps its account', async () => {
    await seedUser(db.rows, 1, 'alice', { role: 'editor' })
    await seedUser(db.rows, 2, 'bob', { role: 'editor' })
    await seedDeck(db.rows, 'talk')
    await db.rows.insert('projects', { slug: 'divers', title: 'Divers', createdAt: NOW, updatedAt: NOW })
    await db.rows.insert('deckPermissions', [{ deckSlug: 'talk', userId: 1, role: 'editor', grantedBy: 'boss', createdAt: NOW }, { deckSlug: 'talk', userId: 2, role: 'viewer', grantedBy: 'boss', createdAt: NOW }])
    await db.rows.insert('projectPermissions', { projectSlug: 'divers', userId: 1, role: 'viewer', grantedBy: 'boss', createdAt: NOW })
    await store().leave(1)
    await expect(store().roleOf(1)).resolves.toBeNull()
    expect((await db.rows.select('deckPermissions')).map(row => row.userId)).toEqual([2])
    expect(await db.rows.select('projectPermissions')).toEqual([])
    await expect(db.instance.accounts.getAccount(1)).resolves.toMatchObject({ login: 'alice' })
    await expect(store().leave(1)).resolves.toBeUndefined()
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

  it('leaves one space and keeps the other', async () => {
    const second = db.inSpace(await db.addSpace())
    await db.instance.accounts.upsertOnLogin({ id: 1, login: 'alice' })
    await second.members.setRole(1, 'owner')
    await db.stores.members.setRole(1, 'editor')
    await db.stores.members.leave(1)
    await expect(second.members.roleOf(1)).resolves.toBe('owner')
  })
})
