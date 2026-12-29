import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { expect, test } from '@playwright/test'

// The commands of the operator as the Docker image holds them: from a folder
// that has the built server alone, on a database of their own.
test('the commands run beside the built server', () => {
  const folder = mkdtempSync(join(tmpdir(), 'vignettes-commands-'))
  const env = { ...process.env, NUXT_DATABASE_DRIVER: '', NUXT_DATABASE_URL: '', NUXT_PGLITE_DIR: join(folder, 'pglite'), NUXT_STUDIO_URL: 'https://studio.example.org', NUXT_PUBLIC_DECKS_URL: 'https://decks.example' }
  const run = (file: string, args: string[], cwd: string) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [file, ...args], { cwd, env, encoding: 'utf8' })
    return { status, stdout, stderr }
  }
  const command = (name: string, ...args: string[]) => run(`.output/server/commands/${name}.mjs`, args, folder)
  try {
    // A copy: through a link, Node would find the packages of the repository.
    cpSync(resolve('.output/server'), join(folder, '.output/server'), { recursive: true, verbatimSymlinks: true })
    expect(run('scripts/db-migrate.ts', [], process.cwd())).toMatchObject({ status: 0 })
    expect(command('space-rename', 'default', 'atelier')).toMatchObject({ status: 0, stdout: expect.stringContaining('default devient atelier') })
    expect(command('space-suspension', 'atelier', 'on', 'Motif')).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining('est le premier espace') })
    expect(command('space-report')).toMatchObject({ status: 0, stdout: expect.stringContaining('espace 1 atelier') })
    expect(command('space-export', 'atelier', join(folder, 'export'))).toMatchObject({ status: 0, stdout: expect.stringContaining('fichiers écrits : 0') })
    expect(command('account-remove', 'zoe')).toMatchObject({ status: 2, stderr: expect.stringContaining('Usage') })
  }
  finally {
    rmSync(folder, { recursive: true })
  }
})
