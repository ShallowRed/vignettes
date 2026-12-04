import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { freezeDeck as buildBundle, buildFreezeDescriptor } from '@vignettes/freeze'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { canActorEditDeck, gateOptionsOf } from '../../layers/studio/server/utils/access'
import { useDbContent, useDeckMeta, usePermissionStore } from '../../layers/studio/server/utils/sources'
import { anon, asUser, bearer, seedAccount, setupServerDb, stubH3Globals, testRows } from './helpers/server-db'

// The freeze and the unfreeze of a deck, on their handlers, against bundles
// written in a `.frozen/` directory under a temporary working directory.
stubH3Globals()
setupServerDb()

const { default: freeze } = await import('../../layers/studio/server/api/presentations/[slug]/freeze.post')
const { default: unfreeze } = await import('../../layers/studio/server/api/presentations/[slug]/unfreeze.post')
const { default: createToken } = await import('../../layers/studio/server/api/tokens/index.post')
const { default: resolveAlias } = await import('../../layers/studio/server/api/p/[alias].get')
const { default: restore } = await import('../../layers/studio/server/api/admin/trash/decks/[slug]/restore.post')

const OWNER = { id: 1, login: 'ann' }
const EDITOR = { id: 2, login: 'eve' }
const VIEWER = { id: 3, login: 'vic' }
const TEXT = '---\ntitle: Talk\n---\n\n# Talk\n'
const STATIC = { app: { cdnURL: 'https://static.example' }, public: {} }
const BASE = `https://static.example/frozen/${'a'.repeat(22)}/`

const cwd = process.cwd()
const workdir = mkdtempSync(join(tmpdir(), 'deck-lifecycle-'))
beforeAll(() => process.chdir(workdir))
afterAll(() => {
  process.chdir(cwd)
  rmSync(workdir, { recursive: true, force: true })
})

/** A bundle of `slug` under `.frozen/<name>/`: its page, its text and its publication mark, each when given. */
function writeBundle(name: string, slug: string, files: { page?: boolean, source?: string, base?: string | null } = {}) {
  const dir = join(workdir, '.frozen', name)
  rmSync(dir, { recursive: true, force: true })
  if (files.page ?? true) {
    mkdirSync(join(dir, 'slides', `${slug}--standalone`), { recursive: true })
    writeFileSync(join(dir, 'slides', `${slug}--standalone`, 'index.html'), '<h1>talk</h1>')
  }
  if (files.source !== undefined) {
    mkdirSync(join(dir, 'source'), { recursive: true })
    writeFileSync(join(dir, 'source', `${slug}.md`), files.source)
  }
  if (files.base !== undefined)
    writeFileSync(join(dir, 'static-base'), JSON.stringify({ base: files.base, previous: [], pending: [] }))
}

async function publish(slug: string, raw = TEXT) {
  await useDbContent().writer.save({ slug, raw, actor: 'test', accessFromText: true })
}

function request(user: { id: number, login: string }, slug: string, body?: unknown, over: Record<string, unknown> = {}) {
  return asUser(user.id, user.login, { method: 'POST', params: { slug }, body, runtimeConfig: STATIC, ...over })
}

const row = async (slug: string) => (await testRows().select('decks', { slug }))[0]!

const logs: string[] = []

beforeEach(async () => {
  logs.length = 0
  vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => void logs.push(args.join(' ')))
  await seedAccount(OWNER.id, OWNER.login, 'owner')
  await seedAccount(EDITOR.id, EDITOR.login, 'editor')
  await seedAccount(VIEWER.id, VIEWER.login, 'viewer')
  await publish('talk')
  await useDeckMeta().update('talk', { alias: 'talk', status: 'public' })
  writeBundle('talk', 'talk', { source: TEXT, base: BASE })
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(join(workdir, '.frozen'), { recursive: true, force: true })
})

describe('who may freeze and unfreeze', () => {
  it('refuses an anonymous visitor (401) and a viewer (403), and writes nothing', async () => {
    await expect(freeze(anon({ method: 'POST', params: { slug: 'talk' }, runtimeConfig: STATIC }))).rejects.toMatchObject({ statusCode: 401 })
    await expect(freeze(request(VIEWER, 'talk'))).rejects.toMatchObject({ statusCode: 403 })
    await useDeckMeta().setLifecycle('talk', { lifecycle: 'frozen' }, { lifecycle: 'live' })
    await expect(unfreeze(anon({ method: 'POST', params: { slug: 'talk' } }))).rejects.toMatchObject({ statusCode: 401 })
    await expect(unfreeze(request(VIEWER, 'talk'))).rejects.toMatchObject({ statusCode: 403 })
    expect(await row('talk')).toMatchObject({ lifecycle: 'frozen', frozenBundle: null })
    expect(logs.join('\n')).not.toContain('deck-lifecycle-change')
  })

  it('refuses a read token (403), and accepts the write token of an editor', async () => {
    const token = async (scope: string) => (await createToken(asUser(EDITOR.id, EDITOR.login, { method: 'POST', path: '/api/tokens', body: { name: 'CLI', scope } }))).secret
    const read = await token('read')
    const write = await token('write')
    const path = '/api/presentations/talk/freeze'
    await expect(freeze(bearer(read, { method: 'POST', path, params: { slug: 'talk' }, runtimeConfig: STATIC }))).rejects.toMatchObject({ statusCode: 403 })
    expect(await row('talk')).toMatchObject({ lifecycle: 'live' })

    await expect(freeze(bearer(write, { method: 'POST', path, params: { slug: 'talk' }, runtimeConfig: STATIC }))).resolves.toEqual({ slug: 'talk', lifecycle: 'frozen', frozenBundle: 'talk' })
    expect(logs).toContain(`[security] deck-lifecycle-change deck=talk from=live to=frozen bundle=talk by "eve via ${write.slice(0, 12)}" from 127.0.0.1`)
  })
})

describe('freezing a deck', () => {
  it('serves the deck from its bundle through /p/, and leaves a line in the security log', async () => {
    await expect(freeze(request(OWNER, 'talk'))).resolves.toEqual({ slug: 'talk', lifecycle: 'frozen', frozenBundle: 'talk' })
    expect(await row('talk')).toMatchObject({ lifecycle: 'frozen', frozenBundle: 'talk' })
    expect(await resolveAlias(anon({ params: { alias: 'talk' } }))).toMatchObject({ lifecycle: 'frozen', frozenUrl: '/frozen/talk/slides/talk--standalone/' })
    expect(logs).toContain('[security] deck-lifecycle-change deck=talk from=live to=frozen bundle=talk by ann from 127.0.0.1')
  })

  it('archives a deck with archive: true, and moves a frozen deck to archived and back', async () => {
    await expect(freeze(request(EDITOR, 'talk', { archive: true }))).resolves.toMatchObject({ lifecycle: 'archived' })
    await expect(freeze(request(EDITOR, 'talk'))).resolves.toMatchObject({ lifecycle: 'frozen' })
    await expect(freeze(request(EDITOR, 'talk', { archive: true }))).resolves.toMatchObject({ lifecycle: 'archived' })
    expect(logs.filter(line => line.includes('deck-lifecycle-change'))).toHaveLength(3)
  })

  it('takes the bundle named in the request, else the first of frozenBundle, alias and slug whose page exists', async () => {
    await testRows().update('decks', { frozenBundle: 'talk-v1' }, { slug: 'talk' })
    writeBundle('talk-v2', 'talk', { source: TEXT, base: BASE })
    await expect(freeze(request(OWNER, 'talk', { bundle: 'talk-v2' }))).resolves.toMatchObject({ frozenBundle: 'talk-v2' })
    await unfreeze(request(OWNER, 'talk'))
    await testRows().update('decks', { frozenBundle: 'talk-v1' }, { slug: 'talk' })
    await expect(freeze(request(OWNER, 'talk'))).resolves.toMatchObject({ frozenBundle: 'talk' })
  })

  it('reads a bundle that freezeDeck of @vignettes/freeze built from the published text', async () => {
    rmSync(join(workdir, '.frozen'), { recursive: true, force: true })
    const descriptor = buildFreezeDescriptor({ alias: 'talk', slug: 'talk', frozenBundle: 'talk-2026' })
    buildBundle({
      root: workdir,
      descriptor: { ...descriptor, steps: descriptor.steps.map(step => ({ ...step, enabled: step.id === 'host-bundle' })) },
      raw: (await useDbContent().source.load('talk'))!.raw,
      log: () => {},
    })
    // The page comes from the build step, which the test leaves out.
    const dir = join(workdir, descriptor.hostDir)
    mkdirSync(join(dir, 'slides', descriptor.deckDir), { recursive: true })
    writeFileSync(join(dir, 'slides', descriptor.deckDir, 'index.html'), '<h1>talk</h1>')
    writeFileSync(join(dir, 'static-base'), JSON.stringify({ base: BASE, previous: [], pending: [] }))
    await expect(freeze(request(OWNER, 'talk', { bundle: 'talk-2026' }))).resolves.toMatchObject({ frozenBundle: 'talk-2026' })
  })

  it.each([
    ['a deck without alias', async () => testRows().update('decks', { alias: null }, { slug: 'talk' }), 'no-alias'],
    ['a bundle without the page of the deck', async () => writeBundle('talk', 'talk', { page: false, source: TEXT, base: BASE }), 'no-bundle'],
    ['an unpublished bundle on an instance with a static bucket', async () => writeBundle('talk', 'talk', { source: TEXT }), 'unpublished'],
    ['a bundle whose mark has no base', async () => writeBundle('talk', 'talk', { source: TEXT, base: null }), 'unpublished'],
    ['a bundle without its text', async () => writeBundle('talk', 'talk', { base: BASE }), 'stale'],
    ['a bundle of an earlier version', async () => publish('talk', `${TEXT}\nMore.\n`), 'stale'],
    ['a frozen deck', async () => useDeckMeta().setLifecycle('talk', { lifecycle: 'frozen' }, { lifecycle: 'live' }), 'already'],
  ])('refuses %s with 409, and writes nothing', async (_, arrange, reason) => {
    await arrange()
    const before = await row('talk')
    await expect(freeze(request(OWNER, 'talk'))).rejects.toMatchObject({ statusCode: 409, data: { reason } })
    expect(await row('talk')).toEqual(before)
    expect(logs.join('\n')).not.toContain('deck-lifecycle-change')
  })

  it('refuses a deck without published version (stale), an unknown or trashed deck (404), and an invalid slug or bundle name (400)', async () => {
    await useDeckMeta().update('draft-only', { alias: 'draft-only' })
    writeBundle('draft-only', 'draft-only', { source: TEXT, base: BASE })
    await expect(freeze(request(OWNER, 'draft-only'))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'stale' } })
    await expect(freeze(request(OWNER, 'ghost'))).rejects.toMatchObject({ statusCode: 404 })
    await useDeckMeta().softDelete('talk')
    await expect(freeze(request(OWNER, 'talk'))).rejects.toMatchObject({ statusCode: 404 })
    await expect(freeze(request(OWNER, 'Bad Slug'))).rejects.toMatchObject({ statusCode: 400 })
    await expect(freeze(request(OWNER, 'other', { bundle: '..' }))).rejects.toMatchObject({ statusCode: 400 })
  })

  it('accepts a bundle without publication mark on an instance without a static bucket', async () => {
    writeBundle('talk', 'talk', { source: TEXT })
    await expect(freeze(request(OWNER, 'talk', undefined, { runtimeConfig: { app: { cdnURL: '' }, public: {} } }))).resolves.toMatchObject({ lifecycle: 'frozen' })
  })

  it('refuses a bundle named as the bundle, the slug or the alias of another deck, trashed or not', async () => {
    await publish('notes')
    await useDeckMeta().update('notes', { alias: 'notes-alias', frozenBundle: 'notes-2026' })
    for (const name of ['notes-2026', 'notes', 'notes-alias']) {
      writeBundle(name, 'talk', { source: TEXT, base: BASE })
      await expect(freeze(request(OWNER, 'talk', { bundle: name }))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    }

    await useDeckMeta().softDelete('notes')
    await expect(freeze(request(OWNER, 'talk', { bundle: 'notes-2026' }))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    // The restore then brings back a directory where no two decks share a bundle name.
    await expect(freeze(request(OWNER, 'talk'))).resolves.toMatchObject({ frozenBundle: 'talk' })
    await restore(request(OWNER, 'notes'))
    const bundles = (await testRows().select('decks')).filter(deck => deck.alias && !deck.deletedAt).map(deck => deck.frozenBundle ?? deck.slug)
    expect(new Set(bundles).size).toBe(bundles.length)
  })

  it('answers changed when a publication lands between the read and the write', async () => {
    const original = useDbContent().publishedVersion
    vi.spyOn(useDbContent(), 'publishedVersion').mockImplementationOnce(async (slug) => {
      const id = await original(slug)
      await publish('talk', `${TEXT}\nMore.\n`)
      return id
    })
    await expect(freeze(request(OWNER, 'talk'))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'changed' } })
    expect(await row('talk')).toMatchObject({ lifecycle: 'live', frozenBundle: null })
  })
})

describe('unfreezing a deck', () => {
  it('makes a frozen or archived deck live and editable again, and keeps its bundle', async () => {
    await usePermissionStore().set('talk', VIEWER.id, 'editor', 'ann')
    const editor = { id: VIEWER.id, login: VIEWER.login, role: 'viewer' as const }
    for (const archive of [false, true]) {
      await freeze(request(OWNER, 'talk', { archive }))
      expect(await canActorEditDeck(editor, 'talk')).toBe(false)
      await expect(unfreeze(request(EDITOR, 'talk'))).resolves.toEqual({ slug: 'talk', lifecycle: 'live', frozenBundle: 'talk' })
      expect(await row('talk')).toMatchObject({ lifecycle: 'live', frozenBundle: 'talk' })
      expect(await canActorEditDeck(editor, 'talk')).toBe(true)
    }
    expect(logs).toContain(`[security] deck-lifecycle-change deck=talk from=archived to=live bundle=talk by eve from 127.0.0.1`)
  })

  it('answers changed when the state of the deck changes between the read and the write', async () => {
    await freeze(request(OWNER, 'talk'))
    const original = useDeckMeta().get
    vi.spyOn(useDeckMeta(), 'get').mockImplementationOnce(async (slug) => {
      const deck = await original(slug)
      await useDeckMeta().setLifecycle('talk', { lifecycle: 'archived' }, { lifecycle: 'frozen' })
      return deck
    })
    await expect(unfreeze(request(OWNER, 'talk'))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'changed' } })
    expect(await row('talk')).toMatchObject({ lifecycle: 'archived', frozenBundle: 'talk' })
  })

  it('refuses a live deck (not-frozen) and writes nothing', async () => {
    await expect(unfreeze(request(OWNER, 'talk'))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'not-frozen' } })
    expect(logs.join('\n')).not.toContain('deck-lifecycle-change')
  })
})

describe('the access of a frozen deck', () => {
  it('keeps the access the gate reads, for a managed deck and for one that is not', async () => {
    await publish('stub', '---\ntitle: Stub\nstatus: public\n---\n\n# Stub\n')
    await testRows().update('decks', { alias: 'stub' }, { slug: 'stub' })
    writeBundle('stub', 'stub', { source: '---\ntitle: Stub\nstatus: public\n---\n\n# Stub\n', base: BASE })
    for (const slug of ['talk', 'stub']) {
      const access = async () => {
        const { lifecycle: _, ...gate } = (await gateOptionsOf(slug))!
        return { gate, managed: (await row(slug)).managed }
      }
      const before = await access()
      await freeze(request(OWNER, slug))
      expect(await access()).toEqual(before)
      await unfreeze(request(OWNER, slug))
      expect(await access()).toEqual(before)
    }
  })
})
