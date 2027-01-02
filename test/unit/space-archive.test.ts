import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import { Buffer } from 'node:buffer'
import { PassThrough, Writable } from 'node:stream'
import { deckFile, readDeckArchive, zipWriter } from '@vignettes/archive'
import { mediaName } from '@vignettes/core/media'
import JSZip from 'jszip'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { markdownToYDocUpdate } from '../../layers/studio/shared/collab/ydoc'
import { ADAPTERS, useAdapter } from './helpers/adapters'
import { anon, asUser, captureError, stubH3Globals } from './helpers/server-db'

// The archive of a space, written while the browser reads it.
stubH3Globals()
const fixture = vi.hoisted(() => ({
  inSpace: undefined as unknown as (space: number) => SpaceStores,
  instance: undefined as unknown as InstanceStores,
  readMedia: undefined as unknown as (key: string) => Promise<{ body: Uint8Array } | undefined>,
}))
const { currentSpace } = await import('../../layers/studio/server/utils/space')
vi.mock('../../layers/studio/server/utils/db', () => ({
  databaseReady: async () => {},
  servedSpace: () => 1,
  useStores: () => fixture.inSpace(currentSpace()),
  useInstanceStores: () => fixture.instance,
}))
vi.mock('../../layers/studio/server/utils/media-store', () => ({ readMedia: (name: string) => fixture.readMedia(`${currentSpace()}/${name}`) }))

let event: any
vi.stubGlobal('useEvent', () => event)
vi.stubGlobal('getRequestURL', (e: any) => new URL(`http://${e.headers.host}${e.path}`))
vi.stubGlobal('useRuntimeConfig', () => ({ app: {}, public: {}, session: {} }))
const SETTINGS = { NUXT_SESSION_PASSWORD: 'archive-password-with-32-characters', NUXT_STUDIO_URL: 'http://app.example', NUXT_PUBLIC_DECKS_URL: 'http://decks.example', NUXT_SPACE_ADDRESSES: '1' }

const { default: middleware } = await import('../../layers/studio/server/middleware/00.space')
const { resetRateLimits } = await import('../../layers/studio/server/utils/rate-limit')
const { sendSpaceArchive, STALLED_AFTER_MS, takeArchivePlace } = await import('../../layers/studio/server/utils/space-export')
const { default: download } = await import('../../layers/studio/server/api/spaces/[id]/archive.get')

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const [EVE, EDI, NOB] = [5, 6, 7]
const png = (...tail: number[]) => new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...tail])
const [SHARED, OWN, LOST] = [png(1), png(2), png(3)]
const [shared, own, lost] = await Promise.all([SHARED, OWN, LOST].map(data => mediaName(data, 'image/png')))
const citing = (title: string, ...names: (string | undefined)[]) => `# ${title}\n\n${names.map(name => `![](/media/${name})`).join('\n\n')}\n`

let media: Map<string, Uint8Array>
let space: number
const publish = (id: number, slug: string, raw: string) => db.inSpace(id).content.writer.save({ slug, raw, actor: 'unknown', accessFromText: false })

beforeEach(async () => {
  for (const [name, value] of Object.entries(SETTINGS))
    vi.stubEnv(name, value)
  resetRateLimits()
  captureError.mockClear()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  fixture.inSpace = db.inSpace
  fixture.instance = db.instance
  for (const [id, login] of [[EVE, 'eve'], [EDI, 'edi'], [NOB, 'nob']] as const)
    await db.instance.accounts.upsertOnLogin({ id, login })
  await db.rows.update('users', { email: 'eve@example.org' }, { id: EVE })
  space = (await db.instance.spaces.open({ slug: 'equipe', name: 'Équipe', kind: 'team', account: EVE })).id
  await db.inSpace(space).members.setRole(EDI, 'editor')
  media = new Map([[`1/${shared}`, SHARED], [`1/${lost}`, LOST], [`${space}/${shared}`, SHARED], [`${space}/${own}`, OWN]])
  fixture.readMedia = async (key) => {
    const body = media.get(key)
    return body && { body }
  }
  for (const slug of ['bilan', 'guide', 'jete'])
    await publish(1, slug, citing(`Premier ${slug}`, shared, lost))
  await publish(space, 'bilan', citing('Bilan', shared, own))
  await publish(space, 'guide', '# Guide\n')
})
afterAll(() => {
  vi.unstubAllEnvs()
})

async function unzip(chunks: Uint8Array[]): Promise<Record<string, Uint8Array>> {
  const { files } = await JSZip.loadAsync(Buffer.concat(chunks), { checkCRC32: true })
  return Object.fromEntries(await Promise.all(Object.values(files).filter(file => !file.dir).map(async file => [file.name, await file.async('uint8array')])))
}

/** Reads the archive of the space, as a browser that downloads it whole. */
async function archive(locale?: string): Promise<Record<string, Uint8Array>> {
  const response = new PassThrough()
  const chunks: Buffer[] = []
  response.on('data', chunk => chunks.push(chunk))
  await sendSpaceArchive(space, locale, response)
  return unzip(chunks)
}
const text = (data: Uint8Array | undefined) => new TextDecoder().decode(data)

describe('the archive of a space', () => {
  it('holds its own decks and images, each as its own download, beside a first space with the same names', async () => {
    const files = await archive()
    expect(Object.keys(files)).toEqual(['bilan.zip', 'guide.md'])
    expect(text(files['guide.md'])).toBe('# Guide\n')
    const bilan = await readDeckArchive(files['bilan.zip']!)
    expect(bilan).toMatchObject({ slug: 'bilan', text: expect.stringContaining('# Bilan'), description: { origin: { instance: 'http://app.example', space, slug: 'bilan', published: expect.any(String) } } })
    expect((bilan as any).entries).toHaveLength(2)
  })

  it('holds the drafts that differ and the trash apart, and names the images that are gone', async () => {
    const { drafts, deckMeta } = db.inSpace(space)
    await publish(space, 'jete', citing('Jeté', lost, own))
    await deckMeta.softDelete('jete')
    await drafts.create('guide', markdownToYDocUpdate('# Guide revu\n'))
    await drafts.create('bilan', markdownToYDocUpdate(citing('Bilan', shared, own)))
    await drafts.create('neuf', markdownToYDocUpdate(citing('Neuf', lost)))
    const files = await archive()
    expect(Object.keys(files).sort()).toEqual(['bilan.zip', 'brouillons/guide.md', 'brouillons/neuf.md', 'corbeille/jete.zip', 'guide.md', 'images-manquantes.txt'])
    expect(text(files['brouillons/guide.md'])).toBe('# Guide revu\n')
    expect(text(files['images-manquantes.txt'])).toBe(`corbeille/jete.zip : ${lost}\nbrouillons/neuf.md : ${lost}\n`)
    expect(Object.keys(await archive('en'))).toEqual(expect.arrayContaining(['drafts/guide.md', 'trash/jete.zip', 'missing-images.txt']))
  })

  it('gives the images a text names in another way in a folder beside its file', async () => {
    const forms = [`![](/media/${shared}?v=2)`, `![](/media/${own}#star)`, `<div style="background:url(/media/${lost})"></div>`, `![](https://example.org/${'0'.repeat(32)}.png)`]
    await publish(space, 'formes', `# Formes\n\n${forms.join('\n\n')}\n`)
    await publish(space, 'mixte', `# Mixte\n\n![](/media/${own})\n\n[voir](/media/${shared})\n`)
    const files = await archive()
    expect(Object.keys(files).sort()).toEqual(['bilan.zip', `formes.images/${shared}`, `formes.images/${own}`, 'formes.md', 'guide.md', 'images-manquantes.txt', `mixte.images/${shared}`, 'mixte.zip'].sort())
    expect(files[`formes.images/${own}`]).toEqual(OWN)
    expect(text(files['images-manquantes.txt'])).toBe(`formes : ${lost}\n`)
  })

  it('keeps an emptied draft', async () => {
    await db.inSpace(space).drafts.create('guide', markdownToYDocUpdate(''))
    expect(Object.keys(await archive())).toContain('brouillons/guide.md')
  })

  it('stops at the deck that follows a suspension', async () => {
    const readMedia = fixture.readMedia
    fixture.readMedia = async (key) => {
      await db.instance.spaces.setSuspension(space, 'Hameçonnage')
      return await readMedia(key)
    }
    await expect(sendSpaceArchive(space, undefined, new PassThrough().on('error', () => {}).resume())).rejects.toThrow('suspended')
  })

  it('fails when the instance erases the space, during its last deck too', async () => {
    await publish(space, 'zone', citing('Zone', own))
    await db.instance.spaces.close(space, EVE)
    const readMedia = fixture.readMedia
    let left = 3
    fixture.readMedia = async (key) => {
      if (--left === 0)
        await db.instance.purge.eraseSpace(space, new Date(Date.now() + 60_000))
      return await readMedia(key)
    }
    await expect(sendSpaceArchive(space, undefined, new PassThrough().on('error', () => {}).resume())).rejects.toThrow('erased')
    expect(left).toBe(0)
  })

  it('gives a large image by pieces, and takes the time the bucket needs', async () => {
    const large = new Uint8Array(200 * 1024)
    large.set(OWN)
    const name = await mediaName(large, 'image/png')
    media.set(`${space}/${name}`, large)
    await publish(space, 'affiche', citing('Affiche', name))
    const readMedia = fixture.readMedia
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      fixture.readMedia = async (key) => {
        vi.advanceTimersByTime(STALLED_AFTER_MS + 1)
        return await readMedia(key)
      }
      const written: number[] = []
      const response = new Writable({ write: (chunk, _encoding, done) => {
        written.push(chunk.length)
        done()
      } })
      await sendSpaceArchive(space, undefined, response)
      expect(response.writableFinished).toBe(true)
      expect(written.reduce((sum, length) => sum + length, 0)).toBeGreaterThan(large.length)
      expect(Math.max(...written)).toBe(64 * 1024)
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('gives a deck past the bounds of an archive as a folder', async () => {
    const images = await Promise.all(Array.from({ length: 301 }, async (_, at) => {
      const data = png(9, at >> 8, at & 255)
      return { name: await mediaName(data, 'image/png'), data }
    }))
    for (const { name, data } of images)
      media.set(`${space}/${name}`, data)
    await publish(space, 'album', citing('Album', ...images.map(image => image.name), lost))
    const files = await archive()
    expect(Object.keys(files).filter(path => path.startsWith('album.deck/media/'))).toHaveLength(301)
    expect(text(files['album.deck/album.md'])).toContain(`(media/${images[300]!.name})`)
    expect(text(files['album.deck/album.md'])).toContain(`(/media/${lost})`)
    expect(text(files['images-manquantes.txt'])).toBe(`album.deck/album.md : ${lost}\n`)
  })

  it('breaks the connection on an error of the bucket', async () => {
    fixture.readMedia = async () => {
      throw new Error('The bucket does not answer')
    }
    const response = new PassThrough().resume()
    response.on('error', () => {})
    await expect(sendSpaceArchive(space, undefined, response)).rejects.toThrow('The bucket does not answer')
    expect(response.destroyed).toBe(true)
    expect(response.writableFinished).toBe(false)
  })

  it('stops reading once the browser leaves', async () => {
    let read = 0
    const readMedia = fixture.readMedia
    const response = new PassThrough({ highWaterMark: 1 })
    fixture.readMedia = async (key) => {
      read++
      response.destroy()
      return await readMedia(key)
    }
    await sendSpaceArchive(space, undefined, response)
    expect(read).toBeLessThanOrEqual(2)
  })

  it('stops for a browser that reads nothing for a minute', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const asked = Promise.withResolvers<void>()
      const response = new Writable({ highWaterMark: 1, write: () => asked.resolve() })
      const sent = sendSpaceArchive(space, undefined, response)
      await asked.promise
      // `vi.waitFor` would advance the clock.
      while (!vi.getTimerCount())
        await new Promise(resolve => setImmediate(resolve))
      vi.advanceTimersByTime(STALLED_AFTER_MS - 1)
      expect(response.destroyed).toBe(false)
      await vi.advanceTimersByTimeAsync(60_000)
      await sent
      expect(response.destroyed).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    }
    finally {
      vi.useRealTimers()
    }
  })
})

type Visitor = (over: any) => any
const eve: Visitor = over => asUser(EVE, 'eve', over)
const edi: Visitor = over => asUser(EDI, 'edi', over)
const nob: Visitor = over => asUser(NOB, 'nob', over)

/** Asks for the archive as the studio does: the status of a refusal, the address of a redirect, or the names of its files. */
async function ask(visitor: Visitor, id: number | string = space): Promise<number | string | string[]> {
  const path = `/api/spaces/${id}/archive`
  const res = new PassThrough()
  const chunks: Buffer[] = []
  res.on('data', chunk => chunks.push(chunk)).on('error', () => {})
  event = visitor({ method: 'GET', path, params: { id: String(id) }, headers: { host: 'app.example' }, context: {}, node: { req: { url: path }, res } })
  try {
    await middleware(event)
    await (download as any)(event)
    if (event.redirectedTo)
      return event.redirectedTo
    return Object.keys(await unzip(chunks))
  }
  catch (error: any) {
    if (!error.statusCode)
      throw error
    return error.statusCode
  }
}

describe('the route of the archive', () => {
  const FILES = ['bilan.zip', 'guide.md']
  const LATER = '/account?download=later'

  it('answers an owner alone, for an open space and a closed one', async () => {
    await expect(ask(eve)).resolves.toEqual(FILES)
    await expect(ask(edi)).resolves.toBe(403)
    await db.instance.spaces.close(space, EVE)
    await expect(ask(eve)).resolves.toEqual(FILES)
    expect(console.info).toHaveBeenCalledWith(expect.stringMatching(/^\[security\] space-download .*by eve/))
    expect(event.responseHeaders).toMatchObject({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="equipe.zip"', 'Cache-Control': 'no-store' })
    await expect(ask(edi)).resolves.toBe(403)
    await expect(ask(nob)).resolves.toBe(404)
    await expect(ask(eve, 404)).resolves.toBe(404)
    await expect(ask(anon)).resolves.toBe(401)
    await db.instance.spaces.setSuspension(space, 'Hameçonnage')
    await expect(ask(eve)).resolves.toBe(403)
  })

  it('answers a closed account for its personal space alone', async () => {
    const personal = (await db.instance.spaces.open({ slug: 'eve', name: 'Eve', kind: 'personal', account: EVE })).id
    await publish(personal, 'journal', '# Journal\n')
    await db.instance.spaces.close(space, EVE)
    await db.instance.accounts.close(EVE)
    await expect(ask(eve, personal)).resolves.toEqual(['journal.md'])
    await expect(ask(eve, space)).resolves.toBe(404)
  })

  it('writes one archive at a time for an account, two on the instance, and gives each place back', async () => {
    await db.instance.spaces.close(space, EVE)
    const release = takeArchivePlace(EVE)
    await expect(ask(eve)).resolves.toBe(LATER)
    expect(event.redirectCode).toBe(303)
    release!()
    const others = [takeArchivePlace(100)!, takeArchivePlace(101)!]
    await expect(ask(eve)).resolves.toBe(LATER)
    others.forEach(give => give())
    fixture.readMedia = async () => {
      throw new Error('The bucket does not answer')
    }
    // The response is broken: no zip file can be read.
    await expect(ask(eve)).rejects.toThrow()
    expect(captureError).toHaveBeenCalledWith(expect.objectContaining({ message: 'The bucket does not answer' }), expect.anything())
    fixture.readMedia = async key => ({ body: media.get(key)! })
    for (let left = 4; left > 0; left--)
      await expect(ask(eve)).resolves.toEqual(FILES)
    await expect(ask(eve)).resolves.toBe(LATER)
  })

  it('answers without the creation of spaces, and not without their addresses', async () => {
    await db.instance.spaces.close(space, EVE)
    vi.stubEnv('NUXT_SPACE_SIGNUP', '')
    await expect(ask(eve)).resolves.toEqual(FILES)
    vi.stubEnv('NUXT_SPACE_ADDRESSES', '')
    await expect(ask(eve)).resolves.toBe(404)
  })
})

describe('the file of a deck', () => {
  const origin = async () => ({ instance: 'http://app.example', slug: 'bilan', published: null })

  it('is its text without an uploaded image that answers, and its archive with the names of the others left out', async () => {
    const read = async (name: string) => name === own ? OWN : undefined
    await expect(deckFile({ slug: 'bilan', raw: '# Bilan\n', origin, read })).resolves.toEqual({ kind: 'text', reason: 'no-image-cited' })
    await expect(deckFile({ slug: 'bilan', raw: citing('Bilan', lost), origin, read })).resolves.toEqual({ kind: 'text', reason: 'no-image-read' })
    await expect(deckFile({ slug: 'bilan', raw: citing('Bilan', own, lost), origin, read })).resolves.toMatchObject({ kind: 'archive', missing: [lost] })
  })
})

describe('zipWriter', () => {
  it('writes a file that another reader opens, one entry at a time', async () => {
    const zip = zipWriter()
    const chunks = [...zip.add({ path: 'a.md', data: new TextEncoder().encode('# A') }), ...zip.add({ path: 'b.zip', data: OWN }), ...zip.end()]
    await expect(unzip(chunks)).resolves.toEqual({ 'a.md': new TextEncoder().encode('# A'), 'b.zip': OWN })
  })
})
