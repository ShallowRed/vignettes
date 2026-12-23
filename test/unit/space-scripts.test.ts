import type { Database } from '../../layers/studio/server/db/ports'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { databaseEnv } from '../../layers/studio/server/db/config'
import { openDatabaseFile } from '../../layers/studio/server/db/open'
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

function run(script: 'space-create' | 'space-rename', args: string[], variables: Record<string, string> = {}) {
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

describe('the refusals before the database opens', () => {
  it.each([
    ['no title', ['equipe', OWNER], {}, 'Usage'],
    ['no owner', ['equipe', '--title=Équipe'], {}, 'Usage'],
    ['a malformed name', ['Équipe', '--title=Équipe', OWNER], {}, 'minuscules'],
    ['the name of the studio', ['studio-equipe', '--title=Équipe', OWNER], {}, 'le studio porte ce nom'],
    ['the space addresses off', ['equipe', '--title=Équipe', OWNER], { NUXT_SPACE_ADDRESSES: '' }, 'NUXT_SPACE_ADDRESSES=1 manque'],
    ['a SQLite database', ['equipe', '--title=Équipe', OWNER], { NUXT_DATABASE_DRIVER: 'sqlite', NUXT_DB_PATH: 'absent.db' }, 'un seul espace'],
  ])('stop space-create with the code 2: %s', (_, args, variables, reason) => {
    expect(run('space-create', args, variables)).toMatchObject({ status: 2, stderr: expect.stringContaining(reason) })
  })

  it.each([
    ['one name', ['default'], 'Usage'],
    ['an empty title', ['default', 'atelier', '--title='], 'Usage'],
    ['the name of the studio', ['default', 'studio-equipe'], 'le studio porte ce nom'],
  ])('stop space-rename with the code 2: %s', (_, args, reason) => {
    expect(run('space-rename', args)).toMatchObject({ status: 2, stderr: expect.stringContaining(reason) })
  })
})

describe('the scripts on a database', { timeout: PGLITE_TIMEOUT }, () => {
  beforeEach(async () => {
    await makePgliteDir(dir)
  }, PGLITE_TIMEOUT)
  const ownFirstSpace = () => onDatabase(async (database) => {
    await database.instance.accounts.upsertOnLogin({ id: 1, login: 'ann' })
    await database.inSpace(1).members.setRole(1, 'owner')
  })

  it('leave a first space without an owner alone on the instance', async () => {
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 1, stderr: expect.stringContaining('Le premier espace n\'a pas de propriétaire') })
    await expect(spaces()).resolves.toHaveLength(1)
  })

  it('create a space with its owner, and give no name a space has or had to another', async () => {
    await ownFirstSpace()
    expect(run('space-create', ['equipe', '--title=Équipe', OWNER])).toMatchObject({ status: 0, stdout: expect.stringContaining('créé sous le nom equipe') })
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
})
