import { beforeEach, describe, expect, it } from 'vitest'
import { FolderMissingError } from '../../layers/studio/server/db/ports'
import { ADAPTERS, useAdapter } from './helpers/adapters'

describe.each(ADAPTERS)('an invitation ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const stores = () => db.inSpace(1)
  let id: number
  const invite = (over: object = {}) => stores().members.invite({ userId: id, role: 'viewer', invitedAs: 'ann', grantedBy: 'unknown', ...over })

  beforeEach(async () => {
    id = (await db.instance.accounts.invite({ provider: 'github', handle: 'ann' })).id
    await stores().projects.create({ title: 'Client', slug: 'client' })
  })

  it('adds the member with a folder to read, and leaves a member as it is', async () => {
    await expect(invite({ folder: 'client' })).resolves.toBe(true)
    await expect(stores().projectGrants.get('client', id)).resolves.toBe('viewer')

    await stores().members.setRole(id, 'editor')
    await stores().projects.create({ title: 'Other', slug: 'other' })
    await expect(invite({ folder: 'other', invitedAs: 'someone' })).resolves.toBe(false)
    await expect(stores().members.list()).resolves.toMatchObject([{ login: 'ann', role: 'editor', invited: true }])
    await expect(stores().projectGrants.get('other', id)).resolves.toBeNull()
  })

  it('shows the handles of the invitations, in their order, until each person opens the space', async () => {
    const { accounts } = db.instance
    const members = stores().members
    for (const [known, login, invitedAs] of [[71, 'aaron', 'zoe'], [72, 'zack', 'bob']] as const) {
      await accounts.upsertOnLogin({ id: known, login, name: `Name of ${login}`, avatarUrl: `https://example.org/${login}.png` })
      await members.invite({ userId: known, role: 'viewer', invitedAs, folder: 'client', grantedBy: 'unknown' })
      await stores().deckGrants.set('deck', known, 'viewer', 'unknown')
    }
    // The grants are listed by date, the members by the login shown.
    const byLogin = (a: { login: string }, b: { login: string }) => a.login.localeCompare(b.login)
    const lists = async () => [
      await members.list(),
      await stores().deckGrants.listForDeck('deck').then(list => list.sort(byLogin)),
      await stores().projectGrants.listForProject('client').then(list => list.sort(byLogin)),
    ]
    for (const list of await lists()) {
      expect(list.map(({ login, invited }) => ({ login, invited }))).toEqual([{ login: 'bob', invited: true }, { login: 'zoe', invited: true }])
      expect(JSON.stringify(list)).not.toMatch(/aaron|zack/)
    }

    await members.visit(71)
    for (const list of await lists())
      expect(list.map(({ login, invited }) => ({ login, invited }))).toEqual([{ login: 'aaron', invited: false }, { login: 'bob', invited: true }])
    expect((await members.list())[0]).toMatchObject({ name: 'Name of aaron', avatarUrl: 'https://example.org/aaron.png' })
  })

  it('makes one account and one member of two invitations sent together', async () => {
    const send = async () => {
      const account = await db.instance.accounts.invite({ provider: 'github', handle: 'twice' })
      return { id: account.id, joined: await stores().members.invite({ userId: account.id, role: 'viewer', invitedAs: 'twice', grantedBy: 'unknown' }) }
    }
    const [one, two] = await Promise.all([send(), send()])
    expect(one.id).toBe(two.id)
    expect([one.joined, two.joined].sort()).toEqual([false, true])
    await expect(stores().members.list()).resolves.toHaveLength(1)
  })

  it('adds nobody when the folder is missing or in the trash', async () => {
    await stores().projects.softDelete('client')
    for (const folder of ['client', 'nowhere'])
      await expect(invite({ folder })).rejects.toBeInstanceOf(FolderMissingError)
    await expect(stores().members.roleOf(id)).resolves.toBeNull()
  })
})

describe('the id of an account on PostgreSQL', () => {
  const db = useAdapter(ADAPTERS.find(({ name }) => name === 'pglite')!)

  it('is drawn at random, so that it tells nothing about the other accounts', async () => {
    const { accounts } = db.instance
    const ids = [
      (await accounts.invite({ provider: 'github', handle: 'one' })).id,
      (await accounts.invite({ provider: 'github', handle: 'two' })).id,
      (await accounts.upsertOAuthLogin({ provider: 'google', providerId: 'sub', login: 'three@example.org' })).id,
    ]
    expect(new Set(ids).size).toBe(3)
    for (const id of ids)
      expect(id).toBeGreaterThanOrEqual(1_000_000_000)
    expect(ids[1]! - ids[0]!).not.toBe(1)
  })
})
