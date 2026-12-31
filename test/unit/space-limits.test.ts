import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import { Buffer } from 'node:buffer'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readInProcess } from '../../layers/studio/server/utils/deck-reading'
import { useDbContent, useDeckMeta } from '../../layers/studio/server/utils/sources'
import { currentSpace, withSpace } from '../../layers/studio/server/utils/space'
import { markdownToYDocUpdate } from '../../layers/studio/shared/collab/ydoc'
import { TEAM_LIMITS } from '../../layers/studio/shared/spaces/index'
import { ADAPTERS, useAdapter } from './helpers/adapters'
import { asUser, stubH3Globals } from './helpers/server-db'

// The limits of a space, on PostgreSQL, the one database that takes a second space.
stubH3Globals()
const fixture = vi.hoisted(() => ({ inSpace: undefined as unknown as (space: number) => SpaceStores, instance: undefined as unknown as InstanceStores }))
vi.mock('../../layers/studio/server/utils/db', () => ({
  databaseReady: async () => {},
  servedSpace: () => 1,
  useStores: () => fixture.inSpace(currentSpace()),
  useInstanceStores: () => fixture.instance,
}))

const { default: createDeck } = await import('../../layers/studio/server/api/presentations.post')
const { default: duplicateDeck } = await import('../../layers/studio/server/api/presentations/[slug]/duplicate.post')
const { default: saveDraft } = await import('../../layers/studio/server/api/presentations/[slug].put')
const { default: grantDeck } = await import('../../layers/studio/server/api/admin/decks/[slug]/permissions/[userId].put')
const { default: createFolder } = await import('../../layers/studio/server/api/admin/projects/index.post')
const { default: pushContent } = await import('../../layers/studio/server/api/content/push.post')
const { default: uploadMedia } = await import('../../layers/studio/server/api/media.post')

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const EQUIPE = 2
const OWNER = 5
const RAW = '---\ntitle: Deck\n---\n\n# One\n'
const stores = () => db.inSpace(EQUIPE)
const publish = (slug: string) => stores().content.writer.save({ slug, raw: RAW, actor: 'unknown', accessFromText: true })
const limit = (limits: Parameters<InstanceStores['spaces']['setLimits']>[1]) => db.instance.spaces.setLimits(EQUIPE, limits)
const full = (reached: number) => ({ name: 'SpaceLimitError', kind: 'decks', limit: reached })

beforeEach(async () => {
  fixture.inSpace = db.inSpace
  fixture.instance = db.instance
  await expect(db.instance.spaces.create({ slug: 'equipe', name: 'Équipe' })).resolves.toMatchObject({ id: EQUIPE, ...TEAM_LIMITS })
  await db.instance.accounts.upsertOnLogin({ id: OWNER, login: 'eve' })
  await stores().members.setRole(OWNER, 'owner')
})

/** Every store method that adds a deck to the space. */
const ADDITIONS: [string, (slug: string) => Promise<unknown>][] = [
  ['a publication', publish],
  ['a draft', slug => stores().drafts.create(slug, markdownToYDocUpdate(RAW))],
  ['a metadata change', slug => stores().deckMeta.update(slug, { title: 'Deck' })],
  ['a grant', slug => stores().deckGrants.set(slug, OWNER, 'editor', 'unknown')],
]

describe('the limit of decks', () => {
  it.each(ADDITIONS)('refuses %s that adds a deck, and leaves those the space holds open to it', async (_, add) => {
    await publish('known')
    await limit({ deckLimit: 1 })
    await expect(add('new')).rejects.toMatchObject(full(1))
    await expect(add('known')).resolves.not.toThrow()
    await expect(db.rows.select('decks')).resolves.toEqual([])
    await expect(stores().deckMeta.existsIncludingTrashed('new')).resolves.toBe(false)
    await limit({ deckLimit: null })
    await expect(add('new')).resolves.not.toThrow()
  })

  it('counts the decks of the trash, until one is deleted permanently', async () => {
    await publish('first')
    await publish('second')
    await limit({ deckLimit: 2 })
    await stores().deckMeta.softDelete('first')
    await expect(publish('third')).rejects.toMatchObject(full(2))
    await stores().deckMeta.purge('first')
    await expect(publish('third')).resolves.toMatchObject({ key: 'db:third' })
  })

  it('keeps what a space past a lower limit holds, and counts one space at a time', async () => {
    await publish('first')
    await publish('second')
    await limit({ deckLimit: 1 })
    await expect(publish('second')).resolves.toMatchObject({ key: 'db:second' })
    await expect(publish('third')).rejects.toMatchObject(full(1))
    await expect(db.inSpace(1).content.writer.save({ slug: 'third', raw: RAW, actor: 'unknown', accessFromText: true })).resolves.toMatchObject({ key: 'db:third' })
  })

  it('is asked for by every insertion of a deck', () => {
    const directory = fileURLToPath(new URL('../../layers/studio/server/db/postgres/', import.meta.url))
    const inserting = readdirSync(directory).filter(name => name.endsWith('.ts')).map(name => [name, readFileSync(join(directory, name), 'utf8')] as const).filter(([, source]) => /insert\(decks\)/.test(source))
    expect(inserting.length).toBeGreaterThan(0)
    for (const [name, source] of inserting)
      expect(source.match(/await reserveDecks\(tx,/g)?.length, name).toBe(source.match(/insert\(decks\)/g)!.length)
  })
})

describe('the limit of folders', () => {
  const folder = (slug: string) => stores().projects.create({ title: slug, slug })

  it.each<[string, (slug: string) => Promise<unknown>]>([
    ['a creation', folder],
    ['a grant on a path without a folder', slug => stores().projectGrants.set(slug, OWNER, 'viewer', 'unknown')],
    ['content:push', slug => stores().archive.apply([{ kind: 'project', project: { slug, title: slug, order: 0, color: null } }], { by: 'content-push', at: new Date() })],
  ])('is the one of decks, trash included, and refuses %s past it', async (_, add) => {
    await folder('kept')
    await folder('gone')
    await stores().projects.softDelete('gone')
    await limit({ deckLimit: 2 })
    await expect(add('new')).rejects.toMatchObject({ name: 'SpaceLimitError', kind: 'folders', limit: 2 })
    await expect(stores().projects.slugExists('new')).resolves.toBe(false)
    await expect(stores().projects.rename('kept', 'renamed')).resolves.toMatchObject({ slug: 'renamed' })
    await limit({ deckLimit: null })
    await expect(add('new')).resolves.not.toThrow()
  })

  it('is asked for by every insertion of a folder, but the one of a rename', () => {
    const directory = fileURLToPath(new URL('../../layers/studio/server/db/postgres/', import.meta.url))
    const count = (name: string, pattern: RegExp) => readFileSync(join(directory, name), 'utf8').match(pattern)?.length ?? 0
    const inserting = readdirSync(directory).filter(name => name.endsWith('.ts') && count(name, /insert\(projects\)/g) > 0)
    expect(inserting).toContain('project-store.ts')
    for (const name of inserting)
      expect(count(name, /await reserveFolders\(tx,/g), name).toBe(count(name, /insert\(projects\)/g) - count(name, /insert\(projects\)\.values\(\{ \.\.\.current/g))
  })
})

describe('the limit of images', () => {
  const reserve = (name: string, bytes: number) => stores().mediaIndex.reserve(name, bytes)

  it('adds the weight of each image once, and refuses the one that would pass it', async () => {
    await limit({ mediaLimitBytes: 100 })
    await reserve('a.png', 60)
    await expect(reserve('b.png', 41)).rejects.toMatchObject({ kind: 'media', limit: 100 })
    await reserve('a.png', 60)
    await reserve('b.png', 40)
    await expect(reserve('c.png', 1)).rejects.toMatchObject({ kind: 'media', limit: 100 })
    await limit({ mediaLimitBytes: 5 * 1024 ** 3 })
    await reserve('c.png', 1)
    await expect(db.inSpace(1).mediaIndex.reserve('a.png', 60)).resolves.toBeUndefined()
  })

  const cite = async (slug: string, ...names: string[]) => {
    await publish(slug)
    await stores().mediaIndex.record(slug, names)
  }
  const usage = async () => {
    const { imageBytes, releasedBytes } = await stores().archive.usage()
    return [imageBytes, releasedBytes]
  }

  it('gives back the room of a permanently deleted deck at once, but not that of the images another deck cites', async () => {
    await limit({ mediaLimitBytes: 100 })
    await reserve('a.png', 60)
    await reserve('b.png', 40)
    await cite('first', 'a.png', 'b.png')
    await cite('second', 'b.png')
    await stores().deckMeta.softDelete('first')
    await expect(usage()).resolves.toEqual([100, 0])
    await stores().deckMeta.purge('first')
    await expect(usage()).resolves.toEqual([40, 60])
    await expect(db.rowsIn(EQUIPE).select('spaceMedia', { mediaName: 'b.png' })).resolves.toMatchObject([{ releasedAt: null }])
    await reserve('c.png', 60)
    await expect(reserve('d.png', 1)).rejects.toMatchObject({ kind: 'media', limit: 100 })
    await expect(reserve('a.png', 60)).rejects.toMatchObject({ kind: 'media', limit: 100 })
    await expect(usage()).resolves.toEqual([100, 60])
  })

  it('gives back the room of a permanently deleted folder', async () => {
    const { slug } = await stores().projects.create({ title: 'Dossier' })
    await reserve('a.png', 60)
    await reserve('b.png', 40)
    for (const [deck, image] of [['first', 'a.png'], ['second', 'b.png']] as const) {
      await cite(deck, image)
      await stores().deckMeta.update(deck, { project: slug })
    }
    await stores().projects.softDelete(slug)
    await stores().projects.purge(slug)
    await expect(usage()).resolves.toEqual([0, 100])
  })

  it('counts a released image again once a deck cites it, and refuses no text for it', async () => {
    await limit({ mediaLimitBytes: 100 })
    await reserve('a.png', 60)
    await cite('first', 'a.png')
    await stores().deckMeta.purge('first')
    await reserve('b.png', 60)
    await cite('second', 'a.png')
    await expect(usage()).resolves.toEqual([120, 0])
    await reserve('a.png', 60)
    await expect(reserve('c.png', 1)).rejects.toMatchObject({ kind: 'media', limit: 100 })
  })

  it('stores at most twice the limit with the released images, and takes one of them back', async () => {
    await limit({ mediaLimitBytes: 100 })
    for (const name of ['a.png', 'b.png']) {
      await reserve(name, 100)
      await cite(name.slice(0, 1), name)
      await stores().deckMeta.purge(name.slice(0, 1))
    }
    await expect(usage()).resolves.toEqual([0, 200])
    await expect(reserve('c.png', 1)).rejects.toMatchObject({ kind: 'stored-media', limit: 200 })
    await reserve('a.png', 100)
    await expect(usage()).resolves.toEqual([100, 100])
  })

  it('releases nothing in the first space', async () => {
    const first = db.inSpace(1)
    await first.mediaIndex.reserve('a.png', 60)
    await first.content.writer.save({ slug: 'deck', raw: RAW, actor: 'unknown', accessFromText: true })
    await first.mediaIndex.record('deck', ['a.png'])
    await first.deckMeta.purge('deck')
    await expect(first.archive.usage()).resolves.toMatchObject({ imageBytes: 60, releasedBytes: 0 })
  })
})

describe('a request past the limits of the space', () => {
  const cwd = process.cwd()
  const workdir = mkdtempSync(join(tmpdir(), 'space-limits-'))
  beforeAll(() => {
    process.chdir(workdir)
    readInProcess(async request => (await import('../../layers/studio/server/reading/answer')).answerTo(request))
  })
  afterAll(() => {
    process.chdir(cwd)
    rmSync(workdir, { recursive: true, force: true })
  })
  const eve = (over: Record<string, unknown>) => asUser(OWNER, 'eve', over)
  const send = (handler: (event: any) => unknown, over: Record<string, unknown>) => withSpace(EQUIPE, async () => await handler(eve(over)))

  const REQUESTS: [string, () => Promise<unknown>][] = [
    ['a creation', () => send(createDeck, { body: { slug: 'new', title: 'New' } })],
    ['a copy', () => send(duplicateDeck, { params: { slug: 'known' }, body: { slug: 'new', mode: 'edition', title: 'New' } })],
    // These two routes need a deck, which a permanent deletion may take away before they write.
    ['a publication', () => withSpace(EQUIPE, () => useDbContent().writer.save({ slug: 'new', raw: RAW, actor: 'unknown', accessFromText: true }))],
    ['a metadata change', () => withSpace(EQUIPE, () => useDeckMeta().update('new', { title: 'New' }))],
    ['content:push', () => send(pushContent, { body: { stubs: [{ slug: 'new', raw: RAW, registry: null }], apply: true } })],
  ]

  it.each(REQUESTS)('reads the limit of decks after %s (400)', async (_, request) => {
    await publish('known')
    await limit({ deckLimit: 1 })
    await expect(request()).rejects.toMatchObject({ statusCode: 400, statusMessage: expect.stringContaining('its limit of 1 decks, trash included'), data: { reason: 'deck-limit', limit: 1 } })
    await expect(stores().deckMeta.existsIncludingTrashed('new')).resolves.toBe(false)
  })

  it('reads the limit of folders after a creation (400)', async () => {
    await limit({ deckLimit: 0 })
    await expect(send(createFolder, { body: { title: 'New' } })).rejects.toMatchObject({ statusCode: 400, statusMessage: expect.stringContaining('its limit of 0 folders, trash included'), data: { reason: 'folder-limit', limit: 0 } })
  })

  it('answers a save and a share at a free address with 404, and creates no deck there', async () => {
    await expect(send(saveDraft, { params: { slug: 'new' }, body: { raw: RAW } })).rejects.toMatchObject({ statusCode: 404 })
    await expect(send(grantDeck, { params: { slug: 'new', userId: String(OWNER) }, body: { role: 'editor' } })).rejects.toMatchObject({ statusCode: 404 })
    await expect(stores().deckMeta.existsIncludingTrashed('new')).resolves.toBe(false)
  })

  it('still saves a deck the space holds', async () => {
    await publish('known')
    await limit({ deckLimit: 1 })
    await expect(send(saveDraft, { params: { slug: 'known' }, body: { raw: `${RAW}\nTwo` } })).resolves.toMatchObject({ ok: true })
  })

  it('reads the limit of images after an upload (413), and still sends an image the space holds', async () => {
    const png = (last: number) => Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, last])
    const upload = (last: number) => send(uploadMedia, { parts: [{ name: 'file', filename: 'a.png', type: 'image/png', data: png(last) }] })
    await limit({ mediaLimitBytes: 10 })
    await expect(upload(1)).resolves.toMatchObject({ src: expect.stringContaining('/media/') })
    await expect(upload(1)).resolves.toMatchObject({ src: expect.stringContaining('/media/') })
    await expect(upload(2)).rejects.toMatchObject({ statusCode: 413, statusMessage: expect.stringContaining('of images'), data: { reason: 'space-full', limit: 10 } })
    for (const last of [1, 2]) {
      const { src } = await upload(last) as { src: string }
      await publish(`deck-${last}`)
      await stores().mediaIndex.record(`deck-${last}`, [src.slice('/media/'.length)])
      await stores().deckMeta.purge(`deck-${last}`)
    }
    await expect(upload(3)).rejects.toMatchObject({ statusCode: 413, statusMessage: expect.stringContaining('recently deleted decks'), data: { reason: 'space-storage-full', limit: 20 } })
  })
})
