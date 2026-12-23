import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { hasRecetteData, isRecetteSeeded } from '../../layers/studio/server/utils/recette'
import { withSpace } from '../../layers/studio/server/utils/space'
import { stubH3Globals, useMigratedTestDb } from './helpers/server-db'

// The plugin runs at boot, outside a request and so outside a space.
stubH3Globals()
vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
const { default: bringDataSet } = await import('../../layers/studio/server/plugins/recette-dataset') as unknown as { default: () => Promise<void> }

// The seeded images land in `.media/` under the working directory.
const cwd = process.cwd()
const workdir = mkdtempSync(join(tmpdir(), 'recette-dataset-'))
let cleanup: () => Promise<void>
beforeAll(async () => {
  cleanup = await useMigratedTestDb()
  process.chdir(workdir)
})
afterAll(async () => {
  vi.unstubAllEnvs()
  process.chdir(cwd)
  await cleanup()
  rmSync(workdir, { recursive: true, force: true })
})

it('brings the data set to the first space where the kit is on, and removes it where the kit is off', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.stubEnv('NUXT_RECETTE_ENABLED', '1')
  await bringDataSet()
  await expect(withSpace(1, isRecetteSeeded)).resolves.toBe(true)

  vi.stubEnv('NUXT_RECETTE_ENABLED', '')
  await bringDataSet()
  await expect(withSpace(1, hasRecetteData)).resolves.toBe(false)
})
