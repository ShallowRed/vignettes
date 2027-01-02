import { describe, expect, it, vi } from 'vitest'
import { PGLITE_TIMEOUT } from './helpers/adapters'
import { onDatabase, onNewInstance, OWNER, ownFirstSpace, run, spaces } from './helpers/space-scripts'

describe('the scripts that open a space', { timeout: PGLITE_TIMEOUT }, () => {
  onNewInstance()

  it('leave a first space without an owner alone on the instance', async () => {
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 1, stderr: expect.stringContaining('Le premier espace n\'a pas de propriétaire') })
    await expect(spaces()).resolves.toHaveLength(1)
  })

  it('create a space with its owner, and give no name a space has or had to another', async () => {
    await ownFirstSpace()
    expect(run('space-create', ['equipe', '--title= Équipe ', OWNER])).toMatchObject({ status: 0, stdout: expect.stringContaining('« Équipe » créé sous le nom equipe') })
    expect(run('space-rename', ['equipe', 'design'])).toMatchObject({ status: 0, stdout: expect.stringContaining('equipe devient design') })
    for (const name of ['equipe', 'design'])
      expect(run('space-create', [name, '--title=Autre', OWNER]), name).toMatchObject({ status: 1, stderr: expect.stringContaining(`Un espace porte ou a porté le nom ${name}.`) })
    expect(run('space-rename', ['absent', 'autre'])).toMatchObject({ status: 1, stderr: expect.stringContaining('Aucun espace ne porte le nom absent') })
    await expect(spaces()).resolves.toEqual([expect.any(String), 'design'])
  })

  it('complete a space that a stopped run left without its owner, under its current name alone', async () => {
    await ownFirstSpace()
    await onDatabase(async ({ instance }) => {
      await instance.spaces.create({ slug: 'equipe', name: 'Équipe' })
      const { id } = await instance.spaces.create({ slug: 'ancien', name: 'Design' })
      await instance.spaces.rename(id, 'design')
    })
    expect(run('space-create', ['ancien', '--title=Design', OWNER])).toMatchObject({ status: 1, stderr: expect.stringContaining('Un espace porte ou a porté le nom ancien.') })
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 0, stdout: expect.stringContaining('complété sous le nom equipe') })
    const members = await onDatabase(async database => database.inSpace((await database.instance.spaces.bySlug('equipe'))!.id).members.list())
    expect(members.map(({ login, role }) => [login, role])).toEqual([['zoe', 'owner']])
  })

  it('give the name of an erased space to nobody, and a start of the server that listed it writes nothing in it', async () => {
    await ownFirstSpace()
    const applied = await onDatabase(async ({ inSpace, instance, migrateData }) => {
      await instance.accounts.upsertOnLogin({ id: 9, login: 'eve' })
      const { id } = await instance.spaces.create({ slug: 'equipe', name: 'Équipe' })
      await inSpace(id).members.setRole(9, 'owner')
      vi.spyOn(instance.spaces, 'list').mockResolvedValue(await instance.spaces.list())
      await instance.spaces.close(id, 9)
      await instance.purge.eraseSpace(id, new Date(Date.now() + 60_000))
      await migrateData()
      return await Promise.all([1, id].map(async space => (await inSpace(space).rewrites.appliedMigrations()).size > 0))
    })
    expect(applied).toEqual([true, false])
    expect(run('space-suspension', ['equipe', 'on', 'Motif'])).toMatchObject({ status: 1, stderr: 'L\'espace equipe est effacé.\n' })
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 1, stderr: expect.stringContaining('Un espace porte ou a porté le nom equipe.') })
  })

  it('let a space publish from its creation or later, and take the right back', async () => {
    await ownFirstSpace()
    const publishes = (name: string) => onDatabase(async ({ instance }) => (await instance.spaces.bySlug(name))!.publishes)
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 0, stdout: expect.stringContaining('présentations privées') })
    expect(run('space-create', ['design', '--title=Design', OWNER, '--publishes'])).toMatchObject({ status: 0, stdout: expect.stringContaining('présentations publiques autorisées') })
    await expect(publishes('equipe')).resolves.toBe(false)
    await expect(publishes('design')).resolves.toBe(true)

    expect(run('space-publishes', ['equipe', 'on'])).toMatchObject({ status: 0, stdout: expect.stringContaining('accès public et mot de passe autorisés dans') })
    await expect(publishes('equipe')).resolves.toBe(true)
    expect(run('space-publishes', ['equipe', 'on'])).toMatchObject({ status: 0, stdout: expect.stringContaining('déjà le cas') })
    expect(run('space-publishes', ['equipe', 'off'])).toMatchObject({ status: 0, stdout: expect.stringMatching(/présentations privées[\s\S]*effacera les mots de passe/) })
    await expect(publishes('equipe')).resolves.toBe(false)
    expect(run('space-publishes', ['absent', 'on'])).toMatchObject({ status: 1, stderr: expect.stringContaining('Aucun espace ne porte le nom absent') })
    expect(run('space-publishes', ['equipe', 'oui'])).toMatchObject({ status: 2, stderr: expect.stringContaining('Usage') })
  })
})
