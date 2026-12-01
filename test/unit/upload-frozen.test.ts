import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bundleFiles, publicationTarget, uploadBundle } from '../../scripts/upload-frozen.js'

// The files of a frozen bundle, as `scripts/freeze.ts` lays them out.
async function bundle() {
  const dir = mkdtempSync(join(tmpdir(), 'upload-frozen-'))
  for (const path of [
    'slides/talk--standalone/index.html',
    '_nuxt/entry.Dx1.css',
    '_nuxt/builds/latest.json',
    '_fonts/a.woff2',
    'reveal/reveal.js',
    'themes/dsfr/theme.css',
    '_storybook/iframe.html',
    'images/photo.png',
    'source/talk.md',
    'source/provenance.json',
    'favicon.svg',
  ]) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), path)
  }
  return bundleFiles(dir)
}

interface Command { bucket: string, name: string, key?: string, contentType?: string, cacheControl?: string }

/** An S3 bucket that records each command in a log shared by the buckets of a test. */
function bucket(name: string, log: Command[], objects: Record<string, string> = {}, { keepOnDelete = false } = {}) {
  return {
    objects,
    send: async (command: { constructor: { name: string }, input: any }) => {
      const { input } = command
      const kind = command.constructor.name
      log.push({ bucket: name, name: kind, key: input.Key ?? input.Prefix, contentType: input.ContentType, cacheControl: input.CacheControl })
      if (kind === 'GetObjectCommand') {
        if (!(input.Key in objects))
          throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' })
        return { Body: { transformToString: async () => objects[input.Key] } }
      }
      if (kind === 'PutObjectCommand')
        objects[input.Key] = typeof input.Body === 'string' ? input.Body : 'file'
      if (kind === 'ListObjectsV2Command')
        return { Contents: Object.keys(objects).filter(key => key.startsWith(input.Prefix)).map(Key => ({ Key })) }
      if (kind === 'DeleteObjectsCommand') {
        if (keepOnDelete)
          return { Errors: [{ Key: input.Delete.Objects[0].Key, Code: 'AccessDenied' }] }
        for (const { Key } of input.Delete.Objects)
          delete objects[Key]
      }
      return {}
    },
  }
}

const S1 = 'a'.repeat(22)
const S2 = 'b'.repeat(22)
const S3 = 'c'.repeat(22)
const S4 = 'd'.repeat(22)
const base = 'https://instance-static.s3.fr-par.scw.cloud'
const publication = { bucket: { bucket: 'instance-static' }, base }
function mark(secretPath: string | null, previous: string[], pending: string[] = []) {
  return `${JSON.stringify({ base: secretPath && `${base}/frozen/${secretPath}/`, previous, pending })}\n`
}
const markOf = (objects: Record<string, string>) => JSON.parse(objects['frozen/talk/static-base']!)
function silent() {}

describe('uploadBundle', () => {
  it('writes the whole bundle to the private bucket, and nothing else, without the publication key', async () => {
    const log: Command[] = []
    const priv = bucket('private', log)
    await uploadBundle({ alias: 'talk', files: await bundle(), privateBucket: 'p', privateClient: priv, log: silent })
    expect(Object.keys(priv.objects)).toHaveLength(11)
    expect(priv.objects['frozen/talk/static-base']).toBeUndefined()
  })

  it('refuses to write a published bundle without the publication key, which would leave its public copy', async () => {
    const log: Command[] = []
    const priv = bucket('private', log, { 'frozen/talk/static-base': mark(null, [S1]) })
    await expect(uploadBundle({ alias: 'talk', files: await bundle(), privateBucket: 'p', privateClient: priv, log: silent })).rejects.toThrow(/publication key/)
    expect(log.filter(command => command.name !== 'GetObjectCommand')).toEqual([])
  })

  it('refuses an unreadable mark, which might hide public copies', async () => {
    const log: Command[] = []
    const priv = bucket('private', log, { 'frozen/talk/static-base': '{"base":"https://elsewhere.example.org/"}' })
    await expect(uploadBundle({ alias: 'talk', files: await bundle(), privateBucket: 'p', privateClient: priv, publication, staticClient: bucket('static', log), secretPath: S1, log: silent })).rejects.toThrow(/unreadable[^;]*\)$/)
    expect(log.filter(command => command.name !== 'GetObjectCommand')).toEqual([])
  })

  it('publishes the loaded files only, under the secret path, with their headers', async () => {
    const log: Command[] = []
    const priv = bucket('private', log)
    const pub = bucket('static', log)
    await uploadBundle({ alias: 'talk', files: await bundle(), privateBucket: 'p', privateClient: priv, publication, staticClient: pub, secretPath: S1, log: silent })
    expect(Object.keys(pub.objects).sort()).toEqual([
      `frozen/${S1}/_fonts/a.woff2`,
      `frozen/${S1}/_nuxt/entry.Dx1.css`,
      `frozen/${S1}/_storybook/iframe.html`,
      `frozen/${S1}/images/photo.png`,
      `frozen/${S1}/reveal/reveal.js`,
      `frozen/${S1}/themes/dsfr/theme.css`,
    ])
    expect(log.find(command => command.key === `frozen/${S1}/_nuxt/entry.Dx1.css`)).toMatchObject({ contentType: 'text/css; charset=utf-8', cacheControl: 'public, max-age=31536000, immutable' })
    expect(markOf(priv.objects)).toEqual({ base: `${base}/frozen/${S1}/`, previous: [], pending: [] })
  })

  it('writes a pending mark first, then the private copy, the static copy, and the final mark last', async () => {
    const log: Command[] = []
    const priv = bucket('private', log, { 'frozen/talk/static-base': mark(S2, [S1]) })
    const pub = bucket('static', log, { [`frozen/${S1}/reveal/reveal.js`]: 'old', [`frozen/${S2}/reveal/reveal.js`]: 'last' })
    await uploadBundle({ alias: 'talk', files: await bundle(), privateBucket: 'p', privateClient: priv, publication, staticClient: pub, secretPath: S3, log: silent })
    const writes = log.filter(command => command.name !== 'GetObjectCommand' && command.name !== 'ListObjectsV2Command')
    expect(writes[0]).toMatchObject({ bucket: 'private', key: 'frozen/talk/static-base' })
    const lastPrivateFile = writes.findLastIndex(command => command.bucket === 'private' && command.key !== 'frozen/talk/static-base')
    const firstStatic = writes.findIndex(command => command.bucket === 'static')
    expect(lastPrivateFile).toBeLessThan(firstStatic)
    expect(writes.at(-1)).toMatchObject({ bucket: 'private', key: 'frozen/talk/static-base' })
    expect(markOf(priv.objects)).toEqual({ base: `${base}/frozen/${S3}/`, previous: [S2], pending: [] })
    expect(pub.objects[`frozen/${S1}/reveal/reveal.js`]).toBeUndefined()
    expect(pub.objects[`frozen/${S2}/reveal/reveal.js`]).toBe('last')
  })

  it('removes every earlier publication on revoke', async () => {
    const log: Command[] = []
    const priv = bucket('private', log, { 'frozen/talk/static-base': mark(S2, [S1]) })
    const pub = bucket('static', log, { [`frozen/${S1}/reveal/reveal.js`]: 'old', [`frozen/${S2}/reveal/reveal.js`]: 'last' })
    await uploadBundle({ alias: 'talk', files: await bundle(), privateBucket: 'p', privateClient: priv, publication, staticClient: pub, secretPath: S3, revoke: true, log: silent })
    expect(markOf(priv.objects).previous).toEqual([])
    expect(Object.keys(pub.objects).every(key => key.startsWith(`frozen/${S3}/`))).toBe(true)
  })

  it('keeps every secret path in a pending mark when a write fails, and removes the unfinished one on the next run', async () => {
    const log: Command[] = []
    const priv = bucket('private', log, { 'frozen/talk/static-base': mark(S2, [S1]) })
    const failing = {
      send: async () => {
        throw new Error('refused')
      },
    }
    await expect(uploadBundle({ alias: 'talk', files: await bundle(), privateBucket: 'p', privateClient: priv, publication, staticClient: failing, secretPath: S3, log: silent })).rejects.toThrow(/refused \(11 files written to the private bucket, 0 to the static bucket; run the same command again/)
    expect(markOf(priv.objects)).toEqual({ base: null, previous: [S1, S2], pending: [S3] })

    const pub = bucket('static', log, { [`frozen/${S1}/a.css`]: 'x', [`frozen/${S2}/a.css`]: 'x', [`frozen/${S3}/a.css`]: 'x' })
    await uploadBundle({ alias: 'talk', files: await bundle(), privateBucket: 'p', privateClient: priv, publication, staticClient: pub, secretPath: S4, log: silent })
    expect(markOf(priv.objects)).toEqual({ base: `${base}/frozen/${S4}/`, previous: [S2], pending: [] })
    expect(Object.keys(pub.objects).filter(key => !key.startsWith(`frozen/${S4}/`))).toEqual([`frozen/${S2}/a.css`])
  })

  it('fails, and keeps the pending mark, when the static bucket keeps files it was asked to delete', async () => {
    const log: Command[] = []
    const priv = bucket('private', log, { 'frozen/talk/static-base': mark(S2, [S1]) })
    const pub = bucket('static', log, { [`frozen/${S1}/a.css`]: 'x' }, { keepOnDelete: true })
    await expect(uploadBundle({ alias: 'talk', files: await bundle(), privateBucket: 'p', privateClient: priv, publication, staticClient: pub, secretPath: S3, log: silent })).rejects.toThrow(/kept 1 files/)
    expect(markOf(priv.objects)).toMatchObject({ base: null, previous: [S1, S2], pending: [S3] })
  })
})

describe('publicationTarget', () => {
  const env = {
    STATIC_PUBLISH_S3_ACCESS_KEY_ID: 'id',
    STATIC_PUBLISH_S3_SECRET_ACCESS_KEY: 'secret',
    NUXT_STATIC_S3_BUCKET: 'instance-static',
    NUXT_APP_CDN_URL: 'https://instance-static.s3.fr-par.scw.cloud/',
  }

  it('publishes nothing without the publication key', () => {
    expect(publicationTarget({ NUXT_STATIC_S3_BUCKET: 'instance-static' })).toBeUndefined()
  })

  it('writes to the static bucket of the instance with the publication key', () => {
    expect(publicationTarget(env)).toEqual({
      bucket: expect.objectContaining({ bucket: 'instance-static', accessKeyId: 'id', secretAccessKey: 'secret' }),
      base: 'https://instance-static.s3.fr-par.scw.cloud',
    })
  })

  it('refuses the publication key without the bucket or the address of the static bucket', () => {
    expect(() => publicationTarget({ ...env, NUXT_APP_CDN_URL: '' })).toThrow(/NUXT_APP_CDN_URL/)
    expect(() => publicationTarget({ ...env, NUXT_STATIC_S3_BUCKET: '' })).toThrow(/NUXT_STATIC_S3_BUCKET/)
  })
})
