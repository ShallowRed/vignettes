import type { Database } from '../../../layers/studio/server/db/ports'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach } from 'vitest'
import { databaseEnv } from '../../../layers/studio/server/db/config'
import { openDatabaseFile } from '../../../layers/studio/server/db/open'
import { makePgliteDir, PGLITE_TIMEOUT } from './adapters'

// The scripts run as the host runs them, on a PGlite database, which one
// process opens at a time: the test closes it before each run.
let dir: string
/** The directory of the database of the running test. */
export const databaseDir = () => dir
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'vignettes-spaces-')), 'pglite')
})
afterEach(() => rmSync(join(dir, '..'), { recursive: true }))

const ENVIRONMENT = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:NUXT_|DATABASE_URL)/.test(name)))
export const OWNER = '--owner=github:zoe'

export function run(script: 'space-create' | 'space-limits' | 'space-owner' | 'space-publishes' | 'space-rename' | 'space-report' | 'space-suspension' | 'account-remove' | 'account-suspension', args: string[], variables: Record<string, string> = {}) {
  const env = { ...ENVIRONMENT, ...databaseEnv({ driver: 'pglite', dir }), NUXT_SPACE_ADDRESSES: '1', NUXT_STUDIO_URL: 'https://studio-equipe.decks.example', NUXT_PUBLIC_DECKS_URL: 'https://decks.example', ...variables }
  const { status, stdout, stderr } = spawnSync(process.execPath, [`scripts/${script}.ts`, ...args], { encoding: 'utf8', env })
  return { status, stdout, stderr }
}

export async function onDatabase<T>(work: (database: Database) => Promise<T>): Promise<T> {
  const database = await openDatabaseFile({ driver: 'pglite', dir }, { readonly: false })
  try {
    return await work(database)
  }
  finally {
    await database.close()
  }
}

export const spaces = () => onDatabase(async ({ instance }) => (await instance.spaces.list()).map(space => space.slug))

/** Gives each test of the block the database of a new instance. */
export function onNewInstance() {
  beforeEach(async () => {
    await makePgliteDir(dir)
  }, PGLITE_TIMEOUT)
}

export function ownFirstSpace() {
  return onDatabase(async (database) => {
    await database.instance.accounts.upsertOnLogin({ id: 1, login: 'ann' })
    await database.inSpace(1).members.setRole(1, 'owner')
  })
}
