import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appFiles, hasBuildFiles, pushAppFiles, pushTarget, unservedFiles } from '../../scripts/static-push.ts'

function publicDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'static-push-'))
  for (const [path, body] of Object.entries({
    '_nuxt/CAGkRBzC.js': 'export {}',
    '_nuxt/CAGkRBzC.js.br': 'compressed',
    '_nuxt/CAGkRBzC.js.gz': 'compressed',
    '_nuxt/entry.Dx1.css': 'body{}',
    '_nuxt/builds/latest.json': '{}',
    '_nuxt/builds/meta/5f1c2b.json': '{}',
    '_fonts/Hc8sWnRk-Ue4lB3vZ.woff2': 'font',
    'themes/dsfr/fonts/Marianne-Regular.woff2': 'font',
    'favicon.ico': 'icon',
    'themes/dsfr.css': 'body{}',
  })) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  return dir
}

function recordingClient(failOn?: string) {
  const commands: { name: string, input: Record<string, unknown> }[] = []
  return {
    commands,
    send: async (command: { constructor: { name: string }, input: Record<string, unknown> }) => {
      commands.push({ name: command.constructor.name, input: command.input })
      if (command.input.Key === failOn)
        throw new Error('refused')
      return {}
    },
  }
}

describe('appFiles', () => {
  it('lists the files of _nuxt, _fonts and the dsfr theme fonts only, under their path and without their compressed copies', () => {
    expect(appFiles(publicDir()).map(file => file.key).sort()).toEqual([
      '_fonts/Hc8sWnRk-Ue4lB3vZ.woff2',
      '_nuxt/CAGkRBzC.js',
      '_nuxt/builds/latest.json',
      '_nuxt/builds/meta/5f1c2b.json',
      '_nuxt/entry.Dx1.css',
      'themes/dsfr/fonts/Marianne-Regular.woff2',
    ])
  })
})

describe('hasBuildFiles', () => {
  it('finds the build of a public directory, and none in an empty one', () => {
    expect(hasBuildFiles(appFiles(publicDir()))).toBe(true)
    expect(hasBuildFiles(appFiles(mkdtempSync(join(tmpdir(), 'static-push-empty-'))))).toBe(false)
  })

  it('finds no build in a directory that holds fonts only', () => {
    expect(hasBuildFiles([{ key: '_fonts/Hc8sWnRk-Ue4lB3vZ.woff2' }])).toBe(false)
  })
})

describe('unservedFiles', () => {
  it('names a file of the public folder that a stylesheet of the build names outside the app file directories', () => {
    const dir = publicDir()
    writeFileSync(join(dir, '_nuxt/entry.Dx1.css'), 'a{src:url(../themes/dsfr/fonts/Marianne-Regular.woff2)}b{background:url(../themes/minimal/bg.png)}')
    expect(unservedFiles(appFiles(dir))).toEqual(['themes/minimal/bg.png'])
  })
})

describe('pushAppFiles', () => {
  it('writes each file with its type and its cache, and deletes nothing', async () => {
    const client = recordingClient()
    await pushAppFiles(client as never, 'instance-static', appFiles(publicDir()))
    expect(client.commands.every(command => command.name === 'PutObjectCommand')).toBe(true)
    const byKey = Object.fromEntries(client.commands.map(command => [command.input.Key, command.input]))
    expect(byKey['_nuxt/CAGkRBzC.js']).toMatchObject({ Bucket: 'instance-static', ContentType: 'text/javascript; charset=utf-8', CacheControl: 'public, max-age=31536000, immutable' })
    expect(byKey['_fonts/Hc8sWnRk-Ue4lB3vZ.woff2']).toMatchObject({ ContentType: 'font/woff2', CacheControl: 'public, max-age=31536000, immutable' })
    expect(byKey['themes/dsfr/fonts/Marianne-Regular.woff2']).toMatchObject({ ContentType: 'font/woff2', CacheControl: 'public, max-age=86400' })
    expect(byKey['_nuxt/builds/latest.json']).toMatchObject({ ContentType: 'application/json; charset=utf-8', CacheControl: 'no-cache' })
  })

  it('fails when a write fails', async () => {
    const client = recordingClient('_nuxt/entry.Dx1.css')
    await expect(pushAppFiles(client as never, 'instance-static', appFiles(publicDir()), 1)).rejects.toThrow('refused')
    expect(client.commands.at(-1)!.input.Key).toBe('_nuxt/entry.Dx1.css')
  })
})

describe('pushTarget', () => {
  it('pushes nothing without a static url', () => {
    expect(pushTarget({ NUXT_STATIC_S3_BUCKET: 'instance-static' })).toHaveProperty('skip')
  })

  it('refuses a static url without the bucket and its keys', () => {
    expect(pushTarget({ NUXT_APP_CDN_URL: 'https://instance-static.s3.fr-par.scw.cloud/' })).toHaveProperty('error')
    expect(pushTarget({ NUXT_APP_CDN_URL: 'https://instance-static.s3.fr-par.scw.cloud/', NUXT_STATIC_S3_BUCKET: 'instance-static' })).toHaveProperty('error')
  })

  it('gives the static bucket when the static url comes with it', () => {
    expect(pushTarget({
      NUXT_APP_CDN_URL: 'https://instance-static.s3.fr-par.scw.cloud/',
      NUXT_STATIC_S3_BUCKET: 'instance-static',
      NUXT_STATIC_S3_ACCESS_KEY_ID: 'id',
      NUXT_STATIC_S3_SECRET_ACCESS_KEY: 'secret',
    })).toEqual({ bucket: expect.objectContaining({ bucket: 'instance-static' }) })
  })
})
