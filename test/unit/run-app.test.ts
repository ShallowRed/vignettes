import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const BUCKET = { NUXT_FROZEN_S3_BUCKET: 'bucket', NUXT_FROZEN_S3_ACCESS_KEY_ID: 'id', NUXT_FROZEN_S3_SECRET_ACCESS_KEY: 'key' }
const URL = 'postgres://db/app'

describe('run-app.sh', () => {
  let commands: string

  // `node` and `litestream` print their name and the driver they receive.
  beforeAll(() => {
    commands = mkdtempSync(join(tmpdir(), 'run-app-'))
    for (const name of ['node', 'litestream']) {
      writeFileSync(join(commands, name), `#!/bin/sh\necho "${name} $1 driver=$NUXT_DATABASE_DRIVER"\n`)
      chmodSync(join(commands, name), 0o755)
    }
  })

  afterAll(() => rmSync(commands, { recursive: true, force: true }))

  function start(env: Record<string, string>) {
    const { status, stdout } = spawnSync('/bin/sh', ['run-app.sh'], { encoding: 'utf8', env: { PATH: `${commands}:/usr/bin:/bin`, ...env } as NodeJS.ProcessEnv })
    return { status, started: stdout.split('\n').filter(line => /^(?:node|litestream) /.test(line)) }
  }

  const onPostgres = (driver: string) => ({ status: 0, started: [`node .output/server/index.mjs driver=${driver}`] })
  const onSqlite = { status: 0, started: ['litestream restore driver=sqlite', 'litestream replicate driver=sqlite'] }

  it('lets the address of a server decide when no driver is named', () => {
    expect(start({ ...BUCKET, NUXT_DATABASE_URL: URL })).toEqual(onPostgres(''))
    expect(start(BUCKET)).toEqual(onSqlite)
  })

  it('stays on SQLite with NUXT_DATABASE_DRIVER=sqlite, even with the address of a server', () => {
    expect(start({ ...BUCKET, NUXT_DATABASE_DRIVER: 'sqlite', NUXT_DATABASE_URL: URL })).toEqual(onSqlite)
  })

  it('starts nothing with NUXT_DATABASE_DRIVER=postgres and no address', () => {
    expect(start({ ...BUCKET, NUXT_DATABASE_DRIVER: 'postgres', NUXT_DATABASE_URL: URL })).toEqual(onPostgres('postgres'))
    expect(start({ ...BUCKET, NUXT_DATABASE_DRIVER: 'postgres' })).toEqual({ status: 1, started: [] })
  })

  it('starts nothing with another driver', () => {
    expect(start({ ...BUCKET, NUXT_DATABASE_DRIVER: 'mysql', NUXT_DATABASE_URL: URL })).toEqual({ status: 1, started: [] })
  })
})
