import process from 'node:process'
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { LastOwnerError } from '../../layers/studio/server/db/ports'
import { assertCanCreateInProject, assertCanEditDeck, assertCanReadComments, assertOwner, assertPrivileged, gateDeckAccess } from '../../layers/studio/server/utils/access'
import { useDeckMeta, usePermissionStore, useProjectPermissionStore } from '../../layers/studio/server/utils/sources'
import { joinAtLogin, useAccountStore, useMemberStore } from '../../layers/studio/server/utils/users'
import { anon, asUser, seedAccount, setupServerDb, stubH3Globals, testRows } from './helpers/server-db'

// The accounts of an instance with the space addresses: a login creates an
// account without a space, which keeps its session and has no right in one.
stubH3Globals()
setupServerDb()
process.env.NUXT_SESSION_PASSWORD = 'accounts-without-space-password-32-chars'

const { default: listUsers } = await import('../../layers/studio/server/api/admin/users.get')
const { default: invite } = await import('../../layers/studio/server/api/admin/users/invite.post')
const { default: share } = await import('../../layers/studio/server/api/admin/decks/[slug]/permissions.post')
const { default: changeRole } = await import('../../layers/studio/server/api/admin/users/[id].patch')
const { default: removeUser } = await import('../../layers/studio/server/api/admin/users/[id].delete')
const { default: revokeTokens } = await import('../../layers/studio/server/api/admin/users/[id]/tokens.delete')
const { default: upload } = await import('../../layers/studio/server/api/media.post')

const owner = (over: Record<string, unknown> = {}) => asUser(1, 'boss', over)
const nob = () => asUser(4, 'nob')

beforeEach(async () => {
  await seedAccount(1, 'boss', 'owner')
  await seedAccount(2, 'ann', 'viewer')
  await useAccountStore().upsertOnLogin({ id: 4, login: 'nob' })
  await useDeckMeta().update('deck', { title: 'Deck', status: 'private', published: true })
})

describe.each([
  ['without the space addresses', false],
  ['with the space addresses', true],
])('a login %s', (_, addresses) => {
  beforeAll(() => {
    if (addresses)
      process.env.NUXT_SPACE_ADDRESSES = '1'
  })
  afterAll(() => {
    delete process.env.NUXT_SPACE_ADDRESSES
  })

  it('gives the role of the role map, and a member keeps its own', async () => {
    await useAccountStore().upsertOnLogin({ id: 5, login: 'eve' })
    await expect(joinAtLogin({ id: 5 }, 'editor')).resolves.toBe('editor')
    await expect(joinAtLogin({ id: 2 }, 'owner')).resolves.toBe('viewer')
    await expect(joinAtLogin({ id: 2 }, 'viewer')).resolves.toBe('viewer')
  })

  it(`${addresses ? 'leaves' : 'makes'} a viewer of the role map ${addresses ? 'without a space' : 'a member'}`, async () => {
    await expect(joinAtLogin({ id: 4 }, 'viewer')).resolves.toBe(addresses ? 'anonymous' : 'viewer')
    await expect(useMemberStore().roleOf(4)).resolves.toBe(addresses ? null : 'viewer')
  })

  it(`answers an account without a role in the space by ${addresses ? '404' : '401'}, and a visitor by 401`, async () => {
    const status = addresses ? 404 : 401
    for (const guard of [assertOwner, assertPrivileged, assertCanCreateInProject, upload])
      await expect(guard(nob())).rejects.toMatchObject({ statusCode: status })
    await expect(gateDeckAccess(nob(), { slug: 'deck', status: 'private' })).rejects.toMatchObject({ statusCode: status })
    await expect(assertCanEditDeck(nob(), 'deck')).rejects.toMatchObject({ statusCode: status })
    await expect(assertCanReadComments(nob(), 'deck')).rejects.toMatchObject({ statusCode: status })
    for (const guard of [assertOwner, assertPrivileged, assertCanCreateInProject, upload])
      await expect(guard(anon())).rejects.toMatchObject({ statusCode: 401 })
    await expect(assertCanEditDeck(anon(), 'deck')).rejects.toMatchObject({ statusCode: 401 })
    await expect(gateDeckAccess(anon(), { slug: 'deck', status: 'private' })).rejects.toMatchObject({ statusCode: 401 })
  })
})

describe('the accounts of a space, with the space addresses', () => {
  beforeAll(() => {
    process.env.NUXT_SPACE_ADDRESSES = '1'
  })
  afterAll(() => {
    delete process.env.NUXT_SPACE_ADDRESSES
  })

  it('list the members and their roles, without their last login nor their tokens', async () => {
    expect(await listUsers(owner())).toEqual([
      { id: 2, login: 'ann', name: null, avatarUrl: null, role: 'viewer', invited: false },
      { id: 1, login: 'boss', name: null, avatarUrl: null, role: 'owner', invited: false },
    ])
  })

  it('answer the same to an invitation and to a share, whether the instance has the account or not, until it opens the space', async () => {
    await useAccountStore().upsertOnLogin({ id: 4, login: 'nob', name: 'Nob Dy', avatarUrl: 'https://example.org/nob.png' })
    await useAccountStore().upsertOnLogin({ id: 5, login: 'eve', name: 'Eve', avatarUrl: 'https://example.org/eve.png' })
    const pending = (login: string) => ({ id: expect.any(Number), login, name: null, avatarUrl: null, role: 'viewer', invited: true })
    for (const login of ['nob', 'nobody-yet'])
      expect(await invite(owner({ body: { provider: 'github', handle: login.toUpperCase() } }))).toEqual({ ...pending(login), joined: true })
    for (const login of ['eve', 'neither-yet'])
      expect(await share(owner({ params: { slug: 'deck' }, body: { account: { provider: 'github', handle: login }, role: 'viewer' } }))).toEqual({ ok: true, slug: 'deck', userId: expect.any(Number), login, role: 'viewer' })
    expect(await invite(owner({ body: { provider: 'github', handle: 'nob' } }))).toEqual({ ...pending('nob'), joined: false })
    await useProjectPermissionStore().set('client', 4, 'viewer', 'boss')
    expect((await listUsers(owner())).filter(({ invited }) => invited)).toEqual(['eve', 'neither-yet', 'nob', 'nobody-yet'].map(pending))
    expect((await usePermissionStore().listForDeck('deck')).map(({ login, invited }) => ({ login, invited }))).toEqual([{ login: 'eve', invited: true }, { login: 'neither-yet', invited: true }])
    expect((await useProjectPermissionStore().listForProject('client')).map(({ login, invited }) => ({ login, invited }))).toEqual([{ login: 'nob', invited: true }])

    await useMemberStore().visit(4)
    expect((await listUsers(owner())).find(({ id }) => id === 4)).toEqual({ id: 4, login: 'nob', name: 'Nob Dy', avatarUrl: 'https://example.org/nob.png', role: 'viewer', invited: false })
  })

  it('take viewers alone in a personal space', async () => {
    await testRows().update('spaces', { kind: 'personal' }, { id: 1 })
    onTestFinished(() => testRows().update('spaces', { kind: 'team' }, { id: 1 }))
    for (const role of ['editor', 'owner'])
      await expect(invite(owner({ body: { provider: 'github', handle: 'nob', role } }))).rejects.toMatchObject({ statusCode: 400 })
    await expect(invite(owner({ body: { provider: 'github', handle: 'nob' } }))).resolves.toMatchObject({ joined: true })
  })

  it('keep a member who became the last owner meanwhile', async () => {
    const leave = vi.spyOn(useMemberStore(), 'leave').mockRejectedValueOnce(new LastOwnerError(2))
    onTestFinished(() => leave.mockRestore())
    await expect(removeUser(owner({ params: { id: '2' } }))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'last-owner' } })
  })

  it('take a member out of the space with its grants, and keep its account', async () => {
    await usePermissionStore().set('deck', 2, 'viewer', 'boss')
    await expect(removeUser(owner({ params: { id: '2' } }))).resolves.toEqual({ removed: true })
    await expect(useMemberStore().roleOf(2)).resolves.toBeNull()
    await expect(usePermissionStore().get('deck', 2)).resolves.toBeNull()
    await expect(useAccountStore().getAccount(2)).resolves.toMatchObject({ login: 'ann' })
  })

  it('change the role of a member and leave its sessions open', async () => {
    await changeRole(owner({ params: { id: '2' }, body: { role: 'editor' } }))
    await expect(useMemberStore().roleOf(2)).resolves.toBe('editor')
    await expect(useAccountStore().getAccount(2)).resolves.toMatchObject({ sessionVersion: 0 })
  })

  it('leave the tokens of a member to its account (403)', async () => {
    await expect(revokeTokens(owner({ params: { id: '2' } }))).rejects.toMatchObject({ statusCode: 403 })
  })
})
