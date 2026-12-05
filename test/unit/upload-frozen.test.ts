import type { Command } from './helpers/fake-bucket'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { builtText, bundleFiles, bundleInPlace, checkProvenance, makeRoomForBundle, publicationTarget, uploadBundle } from '../../scripts/upload-frozen.js'
import { fakeBucket as bucket } from './helpers/fake-bucket'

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

  it('publishes nothing without the publication key on an instance without a static bucket', () => {
    expect(publicationTarget({})).toBeUndefined()
  })

  it('refuses an upload without the publication key to an instance that has a static bucket, and lets a dry run through', () => {
    const instance = { NUXT_STATIC_S3_BUCKET: 'instance-static', NUXT_APP_CDN_URL: env.NUXT_APP_CDN_URL }
    expect(() => publicationTarget(instance)).toThrow(/needs the publication key/)
    expect(publicationTarget(instance, { upload: false })).toBeUndefined()
  })

  it('refuses a static bucket without its address, and the reverse', () => {
    expect(() => publicationTarget({ NUXT_STATIC_S3_BUCKET: 'instance-static' }, { upload: false })).toThrow(/go together/)
    expect(() => publicationTarget({ NUXT_APP_CDN_URL: env.NUXT_APP_CDN_URL }, { upload: false })).toThrow(/go together/)
  })

  it('writes to the static bucket of the instance with the publication key', () => {
    expect(publicationTarget(env)).toEqual({
      bucket: expect.objectContaining({ bucket: 'instance-static', accessKeyId: 'id', secretAccessKey: 'secret' }),
      base: 'https://instance-static.s3.fr-par.scw.cloud',
    })
  })

  it('refuses the publication key without the static bucket of the instance', () => {
    expect(() => publicationTarget({ ...env, NUXT_APP_CDN_URL: '', NUXT_STATIC_S3_BUCKET: '' })).toThrow(/NUXT_STATIC_S3_BUCKET/)
    expect(() => publicationTarget({ ...env, NUXT_APP_CDN_URL: 'http://instance-static.example.org' })).toThrow(/https NUXT_APP_CDN_URL/)
  })
})

describe('bundleInPlace', () => {
  it('tells an empty place, the same text, and the bundle of another text or another deck apart', async () => {
    const log: Command[] = []
    expect(await bundleInPlace(bucket('private', log), 'p', 'talk', 'talk', 'text')).toBe('none')
    expect(await bundleInPlace(bucket('private', log, { 'frozen/talk/source/talk.md': 'text' }), 'p', 'talk', 'talk', 'text')).toBe('same')
    expect(await bundleInPlace(bucket('private', log, { 'frozen/talk/source/talk.md': 'older text' }), 'p', 'talk', 'talk', 'text')).toBe('other')
    expect(await bundleInPlace(bucket('private', log, { 'frozen/talk/source/other.md': 'text' }), 'p', 'talk', 'talk', 'text')).toBe('other')
    expect(await bundleInPlace(bucket('private', log, { 'frozen/talk-2/source/talk.md': 'text' }), 'p', 'talk', 'talk', 'text')).toBe('none')
  })
})

describe('checkProvenance', () => {
  function built(provenance: Record<string, unknown>) {
    const dir = mkdtempSync(join(tmpdir(), 'upload-frozen-'))
    mkdirSync(join(dir, 'source'))
    writeFileSync(join(dir, 'source', 'provenance.json'), JSON.stringify(provenance))
    return dir
  }

  it('refuses a bundle read on another instance than VIGNETTES_REMOTE', () => {
    const dir = built({ instance: 'https://csplab.example.org' })
    expect(() => checkProvenance(dir, { VIGNETTES_REMOTE: 'https://vignettes.example.org' })).toThrow(/built from https:\/\/csplab.example.org/)
    expect(() => checkProvenance(dir, {})).toThrow(/no instance/)
    expect(() => checkProvenance(dir, { VIGNETTES_REMOTE: 'https://csplab.example.org/' })).not.toThrow()
  })

  it('lets through a bundle built from the local database, which names no instance', () => {
    expect(() => checkProvenance(built({ gitCommit: 'abc1234' }), { VIGNETTES_REMOTE: 'https://vignettes.example.org' })).not.toThrow()
  })

  it('refuses --replace for a bundle built from the local database, and lets it for a bundle read on its instance', () => {
    expect(() => checkProvenance(built({ gitCommit: 'abc1234' }), {}, { replace: true })).toThrow(/--pull <slug> --replace/)
    expect(() => checkProvenance(built({ instance: 'https://csplab.example.org' }), { VIGNETTES_REMOTE: 'https://csplab.example.org' }, { replace: true })).not.toThrow()
  })
})

describe('makeRoomForBundle', () => {
  const mark = 'frozen/talk/static-base'

  it('leaves an empty place and the same text as they are', async () => {
    const log: Command[] = []
    await expect(makeRoomForBundle(bucket('private', log), 'p', 'talk', 'talk', 'text')).resolves.toBe('none')
    await expect(makeRoomForBundle(bucket('private', log, { 'frozen/talk/source/talk.md': 'text' }), 'p', 'talk', 'talk', 'text')).resolves.toBe('same')
    expect(log.filter(command => command.name === 'DeleteObjectsCommand')).toEqual([])
  })

  it('refuses another bundle in place without replace, and removes it except its mark with replace', async () => {
    const objects = { 'frozen/talk/source/other.md': 'text', 'frozen/talk/index.html': '<html>', [mark]: '{}' }
    const priv = bucket('private', [], objects)
    await expect(makeRoomForBundle(priv, 'p', 'talk', 'talk', 'text')).rejects.toThrow(/--replace/)
    expect(priv.writes()).toEqual([])
    await makeRoomForBundle(priv, 'p', 'talk', 'talk', 'text', { replace: true })
    expect(Object.keys(priv.objects)).toEqual([mark])
  })

  it('refuses a bundle whose text is unknown', async () => {
    await expect(makeRoomForBundle(bucket('private', [], { [mark]: '{}', 'frozen/talk/index.html': '<html>' }), 'p', 'talk', 'talk', undefined)).rejects.toThrow(/--replace/)
  })

  it('compares the bundle in place with the text of the built bundle, read from its provenance', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'upload-frozen-'))
    mkdirSync(join(dir, 'source'))
    writeFileSync(join(dir, 'source', 'provenance.json'), JSON.stringify({ slug: 'talk-2026' }))
    writeFileSync(join(dir, 'source', 'talk-2026.md'), 'text')
    const { slug, raw } = builtText(dir, 'talk')
    expect({ slug, raw }).toEqual({ slug: 'talk-2026', raw: 'text' })
    const priv = bucket('private', [], { 'frozen/talk/source/talk-2026.md': 'text' })
    await expect(makeRoomForBundle(priv, 'p', 'talk', slug, raw)).resolves.toBe('same')
  })

  it('lets the same command resume an upload that stopped, without --replace', async () => {
    const files = await bundle()
    const objects: Record<string, string> = {}
    // The fake bucket stores a file as `file`; the first put is the pending mark, the second the text.
    const text = 'file'
    for (const failAt of [2, 3]) {
      let puts = 0
      const flaky = bucket('private', [], objects)
      const send = flaky.send
      flaky.send = async (command) => {
        if (command.constructor.name === 'PutObjectCommand' && ++puts === failAt)
          throw new Error('network')
        return send(command)
      }
      await makeRoomForBundle(flaky, 'p', 'talk', 'talk', text)
      await expect(uploadBundle({ alias: 'talk', files, privateBucket: 'p', privateClient: flaky, publication, staticClient: bucket('static', []), secretPath: S1, log: silent })).rejects.toThrow(/network/)
      expect(Object.keys(objects)).toEqual(failAt === 2 ? ['frozen/talk/static-base'] : ['frozen/talk/static-base', 'frozen/talk/source/talk.md'])
      await expect(makeRoomForBundle(bucket('private', [], objects), 'p', 'talk', 'talk', text)).resolves.toBe(failAt === 2 ? 'none' : 'same')
    }
    await uploadBundle({ alias: 'talk', files, privateBucket: 'p', privateClient: bucket('private', [], objects), publication, staticClient: bucket('static', []), secretPath: S2, log: silent })
    expect(objects['frozen/talk/source/talk.md']).toBe('file')
  })

  it('fails when the private bucket keeps files it was asked to delete', async () => {
    const priv = bucket('private', [], { 'frozen/talk/source/other.md': 'text' }, { keepOnDelete: true })
    await expect(makeRoomForBundle(priv, 'p', 'talk', 'talk', 'text', { replace: true })).rejects.toThrow(/private bucket kept 1 files of frozen\/talk\//)
  })
})
