import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { afterAll, describe, expect, it } from 'vitest'

const script = resolve('scripts/with-secrets.sh')
// A project directory with Infisical set up, and an `infisical` that only says it ran.
const dir = mkdtempSync(join(tmpdir(), 'with-secrets-'))
mkdirSync(join(dir, 'bin'))
writeFileSync(join(dir, 'bin', 'infisical'), '#!/bin/sh\necho "infisical $*"\n')
chmodSync(join(dir, 'bin', 'infisical'), 0o755)
writeFileSync(join(dir, '.infisical.json'), '{}')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

function run(env: Record<string, string>) {
  const { MISE_ENV: _, INFISICAL_DISABLE: __, INFISICAL_ENV: ___, INFISICAL_SECRETS: ____, ...inherited } = process.env
  return spawnSync('sh', [script, 'echo', 'ran'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...inherited, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, ...env },
  })
}

describe('with-secrets.sh', () => {
  it('refuses to run a command with the profile of an instance and Infisical active', () => {
    const result = run({ MISE_ENV: 'csplab' })
    expect(result.status).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('INFISICAL_DISABLE')
  })

  it('runs the command on the profile of an instance with Infisical disabled', () => {
    const result = run({ MISE_ENV: 'csplab', INFISICAL_DISABLE: '1' })
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('ran\n')
  })

  it('runs the command under Infisical without a profile', () => {
    const result = run({})
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('infisical run --env=prod -- echo ran\n')
  })
})
