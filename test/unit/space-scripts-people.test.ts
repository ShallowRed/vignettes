import { describe, expect, it } from 'vitest'
import { PGLITE_TIMEOUT } from './helpers/adapters'
import { onDatabase, onNewInstance, OWNER, ownFirstSpace, run, spaces } from './helpers/space-scripts'

describe('the scripts on the people of a space', { timeout: PGLITE_TIMEOUT }, () => {
  onNewInstance()

  it('suspend a space and an account for a reason, and open them again', async () => {
    await ownFirstSpace()
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 0 })
    const state = () => onDatabase(async ({ instance }) => {
      const { id } = (await instance.accounts.invite({ provider: 'github', handle: 'zoe' }))
      return { id, space: (await instance.spaces.bySlug('equipe'))!.suspension, account: (await instance.accounts.getAccount(id))!.suspension }
    })
    const zoe = String((await state()).id)
    const yan = String(await onDatabase(async ({ instance, inSpace }) => {
      const { id } = await instance.accounts.invite({ provider: 'github', handle: 'yan' })
      await inSpace((await instance.spaces.bySlug('equipe'))!.id).members.setRole(id, 'owner')
      return id
    }))
    expect(run('account-suspension', [zoe, 'on', 'Hameçonnage'])).toMatchObject({ stdout: expect.stringContaining('sans autre propriétaire ouvert') })
    await onDatabase(({ instance }) => instance.accounts.upsertOAuthLogin({ provider: 'github', providerId: '77', login: 'yan' }, { claimInvited: true }))

    // An owner whose account is closed keeps no space open.
    await onDatabase(async ({ instance: { accounts } }) => {
      await accounts.upsertOAuthLogin({ provider: 'github', providerId: '78', login: 'zoe' }, { claimInvited: true })
      await accounts.setSuspension(Number(zoe), null)
      await accounts.close(Number(zoe))
    })
    expect(run('account-suspension', [yan, 'on', 'Hameçonnage'])).toMatchObject({ status: 0, stdout: expect.stringContaining('sans autre propriétaire ouvert') })
    await onDatabase(async ({ instance: { accounts } }) => {
      await accounts.setSuspension(Number(yan), null)
      await accounts.reopen(Number(zoe))
    })

    expect(run('space-suspension', ['equipe', 'on', 'Page', 'd’hameçonnage'])).toMatchObject({ status: 0, stdout: expect.stringContaining('suspendu, motif « Page d’hameçonnage »') })
    expect(run('account-suspension', [zoe, 'on', 'Hameçonnage'])).toMatchObject({ status: 0, stdout: expect.stringMatching(/\(zoe\) : suspendu[\s\S]*propriétaire de equipe, avec yan/) })
    expect(run('account-suspension', [yan, 'on', 'Hameçonnage'])).toMatchObject({ status: 0, stdout: expect.stringContaining('propriétaire de equipe, sans autre propriétaire ouvert') })
    await expect(state()).resolves.toMatchObject({ space: 'Page d’hameçonnage', account: 'Hameçonnage' })
    expect(run('space-suspension', ['equipe', 'off'])).toMatchObject({ status: 0, stdout: expect.stringContaining('ouvert') })
    expect(run('account-suspension', [zoe, 'off'])).toMatchObject({ status: 0, stdout: expect.stringContaining('ouvert') })
    await expect(state()).resolves.toMatchObject({ space: null, account: null })

    expect(run('space-suspension', ['default', 'on', 'Motif'])).toMatchObject({ status: 1, stderr: expect.stringContaining('le premier espace') })
    expect(run('account-suspension', ['1', 'on', 'Motif'])).toMatchObject({ status: 1, stderr: expect.stringContaining('propriétaire du premier espace') })
    for (const args of [['equipe', 'on'], ['equipe', 'on', ' '], ['equipe', 'off', 'Motif']])
      expect(run('space-suspension', args)).toMatchObject({ status: 2, stderr: expect.stringContaining('Usage') })
  })

  it('name an owner of a team, at once for a person who opened it, from the first visit for another', async () => {
    await ownFirstSpace()
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 0 })
    const roles = () => onDatabase(async ({ instance, inSpace }) => (await inSpace((await instance.spaces.bySlug('equipe'))!.id).members.list()).map(({ login, role, invited }) => [login, role, invited]))
    await onDatabase(async ({ instance, inSpace }) => {
      const max = await instance.accounts.invite({ provider: 'github', handle: 'max' })
      await inSpace((await instance.spaces.bySlug('equipe'))!.id).members.invite({ userId: max.id, role: 'viewer', invitedAs: 'max', grantedBy: 'unknown' })
      await instance.accounts.upsertOAuthLogin({ provider: 'github', providerId: '77', login: 'yan' })
      const { id } = await instance.accounts.invite({ provider: 'github', handle: 'yan' })
      await inSpace((await instance.spaces.bySlug('equipe'))!.id).members.setRole(id, 'viewer')
    })
    expect(run('space-owner', ['equipe', '--owner=github:yan'])).toMatchObject({ status: 0, stdout: expect.stringMatching(/yan \(compte \d+\) est propriétaire, dans/) })
    for (const person of ['Eve', 'max'])
      expect(run('space-owner', ['equipe', `--owner=github:${person}`])).toMatchObject({ status: 0, stdout: expect.stringMatching(/(?:eve|max) \(compte \d+\) est propriétaire à partir de sa première visite/) })
    await expect(roles()).resolves.toEqual([['eve', 'owner', true], ['max', 'owner', true], ['yan', 'owner', false], ['zoe', 'owner', true]])

    expect(run('space-owner', ['default', OWNER])).toMatchObject({ status: 1, stderr: expect.stringContaining('se nomment dans le studio') })
    expect(run('space-owner', ['equipe', '--owner=zoe'])).toMatchObject({ status: 2, stderr: expect.stringContaining('Usage') })
  })

  it('name no owner of a personal space, of a deleted team that waits for a suspended owner, nor a closed account', async () => {
    await ownFirstSpace()
    const later = new Date(Date.now() + 60_000)
    const due = () => onDatabase(async ({ instance }) => (await instance.purge.due(later)).spaces)
    await onDatabase(async ({ instance: { accounts, spaces }, inSpace }) => {
      await accounts.upsertOnLogin({ id: 9, login: 'eve' })
      await accounts.upsertOnLogin({ id: 10, login: 'max' })
      await accounts.setSuspension(10, 'Hameçonnage')
      await accounts.upsertOnLogin({ id: 11, login: 'ida' })
      await accounts.close(11)
      const { id: account } = await accounts.upsertOAuthLogin({ provider: 'github', providerId: '78', login: 'lou', email: 'lou@example.org' })
      await spaces.open({ slug: 'lou', name: 'Lou', kind: 'personal', account })
      const { id } = await spaces.create({ slug: 'equipe', name: 'Équipe' })
      await inSpace(id).members.setRole(9, 'owner')
    })
    expect(run('space-owner', ['lou', OWNER])).toMatchObject({ status: 1, stderr: expect.stringContaining('est un espace personnel') })
    for (const [person, state] of [['max', 'suspendu'], ['ida', 'supprimé']])
      expect(run('space-owner', ['equipe', `--owner=github:${person}`])).toMatchObject({ status: 1, stderr: expect.stringContaining(`(${person}) est ${state}`) })
    expect(run('space-create', ['design', '--title=Design', '--owner=github:max'])).toMatchObject({ status: 1, stderr: expect.stringContaining('(max) est suspendu') })
    await expect(spaces()).resolves.not.toContain('design')
    await onDatabase(async ({ instance: { accounts, spaces } }) => {
      await spaces.close((await spaces.bySlug('equipe'))!.id, 9)
      await accounts.setSuspension(9, 'Hameçonnage')
    })
    await expect(due()).resolves.toEqual([])
    expect(run('space-owner', ['equipe', OWNER])).toMatchObject({ status: 1, stderr: expect.stringContaining('est supprimé') })
    expect(run('space-report', ['equipe']).stdout).toMatch(/« Équipe » ; équipe ; supprimé le \d.*\ncompte 9 eve ; owner ; suspendu, motif « Hameçonnage »\n$/)
    await expect(due()).resolves.toEqual([])
  })

  it('delete an account of the instance, unless it owns a space', async () => {
    await ownFirstSpace()
    const role = (value: 'owner' | 'viewer') => onDatabase(async ({ instance, inSpace }) => inSpace((await instance.spaces.bySlug('equipe'))!.id).members.setRole(2, value))
    await onDatabase(async ({ instance, inSpace }) => {
      await instance.accounts.upsertOnLogin({ id: 2, login: 'zoe' })
      await instance.accounts.upsertOnLogin({ id: 3, login: 'yan' })
      const { id } = await instance.spaces.create({ slug: 'equipe', name: 'Équipe' })
      await inSpace(id).members.setRole(3, 'owner')
    })
    const account = () => onDatabase(({ instance }) => instance.accounts.getAccount(2))

    await role('owner')
    expect(run('account-remove', ['2'])).toMatchObject({ status: 1, stderr: expect.stringContaining('Le compte 2 (zoe) est propriétaire de equipe') })
    await expect(account()).resolves.toMatchObject({ login: 'zoe' })

    await role('viewer')
    expect(run('account-remove', ['2'])).toMatchObject({ status: 0, stdout: expect.stringContaining('compte 2 (zoe) supprimé') })
    await expect(account()).resolves.toBeNull()
  })
})
