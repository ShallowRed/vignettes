import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../layers/studio/server/db/open'
import { COMMANDS } from '../../scripts/lib/commands'
import { PGLITE_TIMEOUT } from './helpers/adapters'
import { databaseDir, onDatabase, onNewInstance, OWNER, ownFirstSpace, run } from './helpers/space-scripts'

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
  await (await openDatabase({ driver: 'pglite', dir: databaseDir() })).close()
  expect(run('space-limits', ['default', '--decks=5'])).toMatchObject({ status: 1, stderr: expect.stringContaining('attend des migrations') })
})

it('tells in one sentence a database that does not open', () => {
  expect(run('space-limits', ['equipe', '--decks=5'])).toMatchObject({ status: 1, stderr: expect.stringMatching(/^La base ne s'ouvre pas : No PGlite database in .*\n$/) })
  for (const [url, reason] of [['postgres//user:secret@db/app', 'NUXT_DATABASE_URL is not the address of a server.'], ['postgres://user:secret@127.0.0.1:1/app', 'connect ECONNREFUSED 127.0.0.1:1']])
    expect(run('space-limits', ['equipe', '--decks=5'], { NUXT_DATABASE_URL: url! })).toEqual({ status: 1, stdout: '', stderr: `La base ne s'ouvre pas : ${reason}\n` })
  expect(run('space-limits', ['equipe', '--decks=5'], { NUXT_DATABASE_URL: 'postgres://user:secret@localhost:1/app' })).toMatchObject({ status: 1, stderr: expect.stringContaining('ECONNREFUSED') })
})

describe('the scripts on a database', { timeout: PGLITE_TIMEOUT }, () => {
  onNewInstance()

  it('refuse in one sentence', async () => {
    expect(run('space-limits', ['absent', '--decks=5'])).toEqual({ status: 1, stdout: '', stderr: `Aucun espace ne porte le nom absent dans PGlite ${databaseDir()}.\n` })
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
})
