import type { Database } from '../../layers/studio/server/db/ports'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { databaseEnv } from '../../layers/studio/server/db/config'
import { openDatabase, openDatabaseFile } from '../../layers/studio/server/db/open'
import { COMMANDS } from '../../scripts/lib/commands'
import { makePgliteDir, PGLITE_TIMEOUT } from './helpers/adapters'

// The scripts run as the host runs them, on a PGlite database, which one
// process opens at a time: the test closes it before each run.
let dir: string
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'vignettes-spaces-')), 'pglite')
})
afterEach(() => rmSync(join(dir, '..'), { recursive: true }))

const ENVIRONMENT = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:NUXT_|DATABASE_URL)/.test(name)))
const OWNER = '--owner=github:zoe'

function run(script: 'space-create' | 'space-limits' | 'space-owner' | 'space-publishes' | 'space-rename' | 'space-report' | 'space-suspension' | 'account-remove' | 'account-suspension', args: string[], variables: Record<string, string> = {}) {
  const env = { ...ENVIRONMENT, ...databaseEnv({ driver: 'pglite', dir }), NUXT_SPACE_ADDRESSES: '1', NUXT_STUDIO_URL: 'https://studio-equipe.decks.example', NUXT_PUBLIC_DECKS_URL: 'https://decks.example', ...variables }
  const { status, stdout, stderr } = spawnSync(process.execPath, [`scripts/${script}.ts`, ...args], { encoding: 'utf8', env })
  return { status, stdout, stderr }
}

async function onDatabase<T>(work: (database: Database) => Promise<T>): Promise<T> {
  const database = await openDatabaseFile({ driver: 'pglite', dir }, { readonly: false })
  try {
    return await work(database)
  }
  finally {
    await database.close()
  }
}

const spaces = () => onDatabase(async ({ instance }) => (await instance.spaces.list()).map(space => space.slug))

it('come with the built server', () => {
  const scripts = readdirSync('scripts').filter(file => /^(?:space|account)-.*\.ts$/.test(file)).map(file => file.replace('.ts', ''))
  expect(COMMANDS).toEqual(scripts.sort())
})

describe('the refusals before the database opens', () => {
  it.each([
    ['no title', ['equipe', OWNER], {}, 'Usage'],
    ['a title of spaces', ['equipe', '--title=  ', OWNER], {}, 'Usage'],
    ['no owner', ['equipe', '--title=Équipe'], {}, 'Usage'],
    ['a malformed name', ['Équipe', '--title=Équipe', OWNER], {}, 'minuscules'],
    ['the name of the studio', ['studio-equipe', '--title=Équipe', OWNER], {}, 'le studio porte ce nom'],
    ['the address of the studio missing', ['equipe', '--title=Équipe', OWNER], { NUXT_STUDIO_URL: '' }, 'NUXT_STUDIO_URL manque'],
    ['the space addresses off', ['equipe', '--title=Équipe', OWNER], { NUXT_SPACE_ADDRESSES: '' }, 'NUXT_SPACE_ADDRESSES=1 manque'],
    ['a SQLite database', ['equipe', '--title=Équipe', OWNER], { NUXT_DATABASE_DRIVER: 'sqlite', NUXT_DB_PATH: 'absent.db' }, 'un seul espace'],
  ])('stop space-create with the code 2: %s', (_, args, variables, reason) => {
    expect(run('space-create', args, variables)).toMatchObject({ status: 2, stderr: expect.stringContaining(reason) })
  })

  it.each([
    ['one name', ['default'], {}, 'Usage'],
    ['an empty title', ['default', 'atelier', '--title='], {}, 'Usage'],
    ['a title of spaces', ['default', 'atelier', '--title=  '], {}, 'Usage'],
    ['a reserved name', ['default', 'login'], {}, 'réservé'],
    ['the name of the studio', ['default', 'studio-equipe'], {}, 'le studio porte ce nom'],
    ['the address of the studio missing', ['default', 'studio-equipe'], { NUXT_STUDIO_URL: '' }, 'NUXT_STUDIO_URL manque'],
    ['the address of the decks missing', ['default', 'studio-equipe'], { NUXT_PUBLIC_DECKS_URL: '' }, 'NUXT_PUBLIC_DECKS_URL manque'],
  ])('stop space-rename with the code 2: %s', (_, args, variables, reason) => {
    expect(run('space-rename', args, variables)).toMatchObject({ status: 2, stderr: expect.stringContaining(reason) })
  })
})

it('leaves a database without the migrations of this version as it is', { timeout: PGLITE_TIMEOUT }, async () => {
  await (await openDatabase({ driver: 'pglite', dir })).close()
  expect(run('space-limits', ['default', '--decks=5'])).toMatchObject({ status: 1, stderr: expect.stringContaining('attend des migrations') })
})

it('tells in one sentence a database that does not open', () => {
  expect(run('space-limits', ['equipe', '--decks=5'])).toMatchObject({ status: 1, stderr: expect.stringMatching(/^La base ne s'ouvre pas : No PGlite database in .*\n$/) })
  for (const [url, reason] of [['postgres//user:secret@db/app', 'NUXT_DATABASE_URL is not the address of a server.'], ['postgres://user:secret@127.0.0.1:1/app', 'connect ECONNREFUSED 127.0.0.1:1']])
    expect(run('space-limits', ['equipe', '--decks=5'], { NUXT_DATABASE_URL: url! })).toEqual({ status: 1, stdout: '', stderr: `La base ne s'ouvre pas : ${reason}\n` })
  expect(run('space-limits', ['equipe', '--decks=5'], { NUXT_DATABASE_URL: 'postgres://user:secret@localhost:1/app' })).toMatchObject({ status: 1, stderr: expect.stringContaining('ECONNREFUSED') })
})

describe('the scripts on a database', { timeout: PGLITE_TIMEOUT }, () => {
  beforeEach(async () => {
    await makePgliteDir(dir)
  }, PGLITE_TIMEOUT)
  const ownFirstSpace = () => onDatabase(async (database) => {
    await database.instance.accounts.upsertOnLogin({ id: 1, login: 'ann' })
    await database.inSpace(1).members.setRole(1, 'owner')
  })

  it('refuse in one sentence', async () => {
    expect(run('space-limits', ['absent', '--decks=5'])).toEqual({ status: 1, stdout: '', stderr: `Aucun espace ne porte le nom absent dans PGlite ${dir}.\n` })
    await onDatabase(async ({ instance }) => {
      for (const slug of ['equipe', 'design'])
        await instance.spaces.create({ slug, name: 'Équipe' })
    })
    expect(run('space-rename', ['equipe', 'design'])).toEqual({ status: 1, stdout: '', stderr: 'Un autre espace porte ou a porté ce nom.\n' })
    expect(run('space-limits', ['equipe', '--deks=5'])).toMatchObject({ status: 2, stderr: expect.stringMatching(/^Unknown option '--deks'.*\n$/) })
  })

  it('tell an error of the database without the query and its parameters', () => {
    expect(run('account-remove', ['99999999999'])).toMatchObject({ status: 1, stderr: expect.not.stringMatching(/Failed query|params/) })
  })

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

  it('set the limits of a space one at a time, and lift them', async () => {
    await ownFirstSpace()
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 0 })
    const limits = () => onDatabase(async ({ instance }) => (await instance.spaces.bySlug('equipe'))!)
    expect(run('space-limits', ['equipe', '--images=3000'])).toMatchObject({ status: 0, stdout: expect.stringMatching(/300 présentations et autant de dossiers au plus, corbeille comprise, 500\sMo de textes au plus, historique compris, 2,9\sGo d'images au plus/) })
    await expect(limits()).resolves.toMatchObject({ deckLimit: 300, textLimitBytes: 500 * 1024 ** 2, mediaLimitBytes: 3000 * 1024 ** 2 })
    expect(run('space-limits', ['equipe', '--decks=none', '--texts=none', '--images=200'])).toMatchObject({ status: 0, stdout: expect.stringMatching(/présentations et dossiers sans limite, textes sans limite, 200\sMo d'images au plus/) })
    await expect(limits()).resolves.toMatchObject({ deckLimit: null, textLimitBytes: null, mediaLimitBytes: 200 * 1024 ** 2 })

    expect(run('space-limits', ['default', '--decks=5'])).toMatchObject({ status: 1, stderr: expect.stringContaining('le premier espace') })
    for (const args of [['equipe'], ['equipe', '--decks='], ['equipe', '--decks=-1'], ['equipe', '--texts=2.5'], ['equipe', '--images=2.5']])
      expect(run('space-limits', args)).toMatchObject({ status: 2 })
  })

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

  it('list the spaces with their state, their owners and their weight, and the members of one', async () => {
    await ownFirstSpace()
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 0 })
    expect(run('space-suspension', ['equipe', 'on', 'Hameçonnage'])).toMatchObject({ status: 0 })
    await onDatabase(async ({ instance, inSpace }) => {
      const { mediaIndex, content, deckMeta } = inSpace((await instance.spaces.bySlug('equipe'))!.id)
      const image = `${'a'.repeat(32)}.png`
      await mediaIndex.reserve(image, 2 * 1024 ** 2)
      await content.writer.save({ slug: 'bilan', raw: `![](/media/${image})`, actor: 'unknown', accessFromText: false })
      await deckMeta.purge('bilan')
    })
    const { status, stdout } = run('space-report', [])
    expect({ status, lines: stdout.replaceAll(/[\u00A0\u202F]/g, ' ').trim().split('\n') }).toEqual({ status: 0, lines: [
      expect.stringMatching(/^espace 1 default « .+ » ; équipe ; ouvert ; .* ; propriétaires : ann \(compte 1\) ; présentations : 0 ; textes : 0 Mo ; images : 0 Mo \(sans les plus anciennes\)$/),
      expect.stringMatching(/^espace 2 equipe « Équipe » ; équipe ; suspendu, motif « Hameçonnage » ; présentations privées ; propriétaires : zoe \(compte \d+, invité\) ; présentations : 0 ; textes : 0 Mo ; images : 0 Mo, plus 2 Mo d'images inutilisées$/),
    ] })
    expect(run('space-report', ['equipe']).stdout).toMatch(/^espace 2 .*\ncompte \d+ zoe ; owner, invité ; ouvert\n$/)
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
