import { Buffer } from 'node:buffer'
import process from 'node:process'
import { MAX_DECK_LENGTH } from '@vignettes/core/deck'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { answerTo } from '../../layers/studio/server/reading/answer'
import { servedText } from '../../layers/studio/server/reading/served-text'
import { listVisiblePresentations } from '../../layers/studio/server/utils/catalog'
import { hasRoom, useCollabServer, useDraftStore, useSnapshotStore, writeDraftText } from '../../layers/studio/server/utils/collab'
import { useInstanceStores, useStores } from '../../layers/studio/server/utils/db'
import { readInProcess, readPage } from '../../layers/studio/server/utils/deck-reading'
import { READING_LIMITS } from '../../layers/studio/server/utils/reading-queue'
import { useDbContent, useMediaIndex, useProjectStore } from '../../layers/studio/server/utils/sources'
import { markdownToYDocUpdate, yDocUpdateToMarkdown } from '../../layers/studio/shared/collab/ydoc'
import { NOW, seedDeck } from './helpers/adapters'
import { anon, asUser, seedAccount, setupServerDb, stubH3Globals, testRows } from './helpers/server-db'

// The routes of the remote content scripts, reached with the content token.
stubH3Globals()
setupServerDb()

const { default: push } = await import('../../layers/studio/server/api/content/push.post')
const { default: pull } = await import('../../layers/studio/server/api/content/decks.get')
const { default: renameTheme } = await import('../../layers/studio/server/api/content/theme-rename.post')

const token = (over: Record<string, unknown>) => anon({ headers: { authorization: 'Bearer secret-token' }, ...over })
const stub = (slug: string, raw: string, over: Record<string, unknown> = {}) => ({ slug, raw, registry: null, ...over })
// Texts that publish: a deck without a title holds an error, which a push refuses.
const V1 = '---\ntitle: V\n---\n\n# v1'
const V2 = '---\ntitle: V\n---\n\n# v2'

let previous: string | undefined
beforeAll(() => {
  previous = process.env.NUXT_CONTENT_TOKEN
  process.env.NUXT_CONTENT_TOKEN = 'secret-token'
})
afterAll(() => {
  if (previous === undefined)
    delete process.env.NUXT_CONTENT_TOKEN
  else process.env.NUXT_CONTENT_TOKEN = previous
})

describe('the content routes', () => {
  it('refuse a request without the token or a privileged session', async () => {
    await expect(pull(anon({ query: { slugs: 'deck' } }))).rejects.toMatchObject({ statusCode: 401 })
    await seedAccount(7, 'viewer', 'viewer')
    await expect(pull(asUser(7, 'viewer', { query: { slugs: 'deck' } }))).rejects.toMatchObject({ statusCode: 403 })
  })

  it('push ignores the unlisted key and field: a public deck it creates is in the public catalog', async () => {
    const raw = '---\ntitle: Hidden\nstatus: public\nunlisted: true\n---\n\n# One'
    await expect(push(token({ body: { stubs: [stub('hidden', raw, { unlisted: true })], apply: true } })))
      .resolves
      .toEqual([{ slug: 'hidden', action: 'create', folderMissing: null }])
    expect((await listVisiblePresentations(anon())).map(deck => deck.slug)).toContain('hidden')
  })

  it('push keeps private a deck whose text is public in a space that does not publish, and says so', async () => {
    await useInstanceStores().spaces.setPublishes(1, false)
    const open = stub('open', '---\ntitle: Open\nstatus: public\n---\n\n# One')
    for (const apply of [false, true]) {
      await expect(push(token({ body: { stubs: [open, stub('closed', V1)], apply } }))).resolves.toEqual([
        { slug: 'open', action: 'create', folderMissing: null, keptPrivate: true },
        { slug: 'closed', action: 'create', folderMissing: null },
      ])
    }
    await expect(testRows().select('decks', { slug: 'open' })).resolves.toMatchObject([{ status: 'private', managed: true }])
  })

  it('push turns private the row of a known deck whose text is public in a space that does not publish, and pull reads it so', async () => {
    await seedDeck(testRows(), 'known', { status: 'public', accessPasswordHash: 'hash' })
    await useInstanceStores().spaces.setPublishes(1, false)
    await expect(pull(token({ query: { slugs: 'known' } }))).resolves.toMatchObject([{ status: 'private' }])
    const raw = '---\ntitle: Known\nstatus: public\n---\n\n# Two'
    await expect(push(token({ body: { stubs: [stub('known', raw)], apply: true } }))).resolves.toMatchObject([{ action: 'republish', keptPrivate: true }])
    await expect(testRows().select('decks', { slug: 'known' })).resolves.toMatchObject([{ status: 'private', accessPasswordHash: null }])
  })

  it('push plans, then creates a deck from its frontmatter and the registry', async () => {
    const raw = '---\ntitle: Pushed\nstatus: public\n---\n\n# One'
    const registry = { alias: 'pushed-alias' }
    await expect(push(token({ body: { stubs: [stub('pushed', raw, { registry })], apply: false } })))
      .resolves
      .toEqual([{ slug: 'pushed', action: 'create', folderMissing: null }])
    expect(await testRows().select('decks', { slug: 'pushed' })).toEqual([])

    const log = vi.spyOn(console, 'info').mockImplementation(() => {})
    await push(token({ body: { stubs: [stub('pushed', raw, { registry })], apply: true } }))
    expect(log).toHaveBeenCalledWith('[content] content-token pushed pushed (create)')
    log.mockRestore()
    expect((await testRows().select('decks', { slug: 'pushed' }))[0]).toMatchObject({ title: 'Pushed', status: 'public', alias: 'pushed-alias', managed: true })
    await expect(push(token({ body: { stubs: [stub('pushed', raw)], apply: true } })))
      .resolves
      .toEqual([{ slug: 'pushed', action: 'identical', folderMissing: null }])
  })

  it('push refuses a batch whose created or republished deck holds an error, and writes none of it', async () => {
    const stubs = [stub('clean', V1), stub('broken', '---\ntitle: Broken\n---\n\n::Columns\nText\n')]
    for (const apply of [false, true]) {
      await expect(push(token({ body: { stubs, apply } }))).rejects.toMatchObject({
        statusCode: 400,
        data: { problems: { broken: [{ code: 'unclosed', line: 5, column: 0 }] } },
      })
    }
    expect(await testRows().select('decks', { slug: 'clean' })).toEqual([])
  })

  it('push republishes a deck it owns with its access axes untouched, and refuses a trashed one', async () => {
    await push(token({ body: { stubs: [stub('owned', '---\ntitle: Owned\n---\n\n# One')], apply: true } }))
    await push(token({ body: { stubs: [stub('owned', '---\ntitle: Renamed\nstatus: public\n---\n\n# Two')], apply: true } }))
    expect((await testRows().select('decks', { slug: 'owned' }))[0]).toMatchObject({ title: 'Renamed', status: 'private' })
    expect(await testRows().select('deckVersions', { deckSlug: 'owned' })).toHaveLength(2)

    await seedDeck(testRows(), 'binned', { deletedAt: NOW })
    // A trashed deck is left out of the push, and of its check.
    await expect(push(token({ body: { stubs: [stub('binned', '# no title')], apply: true } })))
      .resolves
      .toEqual([{ slug: 'binned', action: 'trashed', folderMissing: null }])
  })

  it('push refuses (409) a deck published while the server reads the batch, and writes none of it', async () => {
    await push(token({ body: { stubs: [stub('owned', V1)], apply: true } }))
    readInProcess(async (request) => {
      await useDbContent().writer.save({ slug: 'owned', raw: '---\ntitle: V\n---\n\n# From the editor', actor: 'unknown', accessFromText: true })
      return answerTo(request)
    })
    await expect(push(token({ body: { stubs: [stub('fresh', V1), stub('owned', V2)], apply: true } }))).rejects.toMatchObject({ statusCode: 409, data: { conflict: true } })
    readInProcess(answerTo)
    expect((await useDbContent().source.load('owned'))!.raw).toContain('From the editor')
    expect(await testRows().select('decks', { slug: 'fresh' })).toEqual([])
  })

  it.each([
    ['frozen', { lifecycle: 'frozen' }],
    ['trashed', { deletedAt: NOW }],
  ] as const)('push leaves out a deck %s while the server reads the batch', async (action, change) => {
    await push(token({ body: { stubs: [stub('owned', V1)], apply: true } }))
    readInProcess(async (request) => {
      await testRows().update('decks', change, { slug: 'owned' })
      return answerTo(request)
    })
    await expect(push(token({ body: { stubs: [stub('owned', V2)], apply: true } }))).resolves.toEqual([{ slug: 'owned', action, folderMissing: null }])
    readInProcess(answerTo)
    expect(await testRows().select('deckVersions', { deckSlug: 'owned' })).toHaveLength(1)
  })

  it('push writes nothing once its time is over, and says what to do', async () => {
    const clock = vi.spyOn(Date, 'now')
    readInProcess(async (request) => {
      clock.mockReturnValue(Date.now() + READING_LIMITS.requestMs + 1)
      return answerTo(request)
    })
    const late = push(token({ body: { stubs: [stub('one', V1), stub('two', V2)], apply: true } }))
    await expect(late).rejects.toMatchObject({ statusCode: 503, statusMessage: expect.stringContaining('several pushes') })
    clock.mockRestore()
    readInProcess(answerTo)
    expect(await testRows().select('decks')).toEqual([])
  })

  it('push answers the 429 of an account that already has its readings', async () => {
    await seedAccount(8, 'ed', 'editor')
    readInProcess(() => new Promise(() => {}))
    const send = (slug: string) => push(asUser(8, 'ed', { body: { stubs: [stub(slug, `${V1} ${slug}`)], apply: true } }))
    void send('one').catch(() => {})
    void send('two').catch(() => {})
    await vi.waitFor(async () => expect(send('three')).rejects.toMatchObject({ statusCode: 429 }))
    readInProcess(answerTo)
  })

  it('push keeps the slides it read for the first visit of the deck', async () => {
    const kinds: string[] = []
    readInProcess((request) => {
      kinds.push(request.kind)
      return answerTo(request)
    })
    await push(token({ body: { stubs: [stub('fresh', V1)], apply: true } }))
    await readPage(anon(), servedText(V1), { slug: 'fresh', draft: false })
    expect(kinds).toEqual(['check'])
    readInProcess(answerTo)
  })

  it('push names the deck the server cannot read, without a line', async () => {
    const heavy = push(token({ body: { stubs: [stub('lourd', `${V1}\n\n${'- a\n'.repeat(20_000)}`)], apply: true } }))
    await expect(heavy).rejects.toMatchObject({ statusCode: 400, statusMessage: expect.stringMatching(/lourd \(too heavy: .*split it/), data: { problems: { lourd: [{ code: 'deck-too-heavy' }] } } })
  })

  it('push brings along a draft that holds the version it replaces, in its lineage, and tells an open room', async () => {
    const push1 = (raw: string, apply = true) => push(token({ body: { stubs: [stub('followed', raw)], apply } }))
    await push1(V1)
    const open = await useCollabServer().openDirectConnection('followed', { deck: 'followed', space: 1 })
    const tab = new Y.Doc()
    Y.applyUpdate(tab, Y.encodeStateAsUpdate(open.document!))
    const announced = vi.spyOn(open.document!, 'broadcastStateless')
    const snapshots = await useSnapshotStore().list('followed')

    await expect(push1(V2, false)).resolves.toEqual([{ slug: 'followed', action: 'republish', folderMissing: null, draft: 'updated' }])
    expect(open.document!.getText('codemirror').toString()).toBe(V1)
    await expect(push1(V2)).resolves.toEqual([{ slug: 'followed', action: 'republish', folderMissing: null, draft: 'updated' }])
    expect(open.document!.getText('codemirror').toString()).toBe(V2)
    expect(announced).toHaveBeenCalledWith(expect.stringContaining('"published"'))
    Y.applyUpdate(tab, (await useDraftStore().load('followed'))!)
    expect(tab.getText('codemirror').toString()).toBe(V2)
    expect(await useSnapshotStore().list('followed')).toEqual(snapshots)
    await open.disconnect()
  })

  it('push keeps a draft with changes the editor did not publish, and gives no draft to a deck without one', async () => {
    const push1 = (slug: string, raw: string) => push(token({ body: { stubs: [stub(slug, raw)], apply: true } }))
    await push1('edited', V1)
    await writeDraftText('edited', '# v1 edited online')
    const stamp = await useDraftStore().stamp('edited')
    await expect(push1('edited', V2)).resolves.toEqual([{ slug: 'edited', action: 'republish', folderMissing: null, draft: 'kept' }])
    expect(yDocUpdateToMarkdown((await useDraftStore().load('edited'))!)).toBe('# v1 edited online')
    expect(await useDraftStore().stamp('edited')).toBe(stamp)

    await push1('bare', V1)
    await expect(push1('bare', V2)).resolves.toEqual([{ slug: 'bare', action: 'republish', folderMissing: null, draft: 'none' }])
    expect(await useDraftStore().load('bare')).toBeNull()

    // A deck never published whose draft was written in the studio.
    await writeDraftText('unpublished', '# work in progress')
    await expect(push1('unpublished', V1)).resolves.toEqual([{ slug: 'unpublished', action: 'republish', folderMissing: null, draft: 'kept' }])
    expect(yDocUpdateToMarkdown((await useDraftStore().load('unpublished'))!)).toBe('# work in progress')
  })

  it('push writes nothing to a draft that already holds the new version', async () => {
    const push1 = (raw: string) => push(token({ body: { stubs: [stub('ahead', raw)], apply: true } }))
    await push1(V1)
    await writeDraftText('ahead', V2)
    const stamp = await useDraftStore().stamp('ahead')
    const snapshots = await useSnapshotStore().list('ahead')
    await expect(push1(V2)).resolves.toEqual([{ slug: 'ahead', action: 'republish', folderMissing: null, draft: 'updated' }])
    expect(await useDraftStore().stamp('ahead')).toBe(stamp)
    expect(await useSnapshotStore().list('ahead')).toEqual(snapshots)
  })

  it('push brings along the draft of a room still loading', async () => {
    const push1 = (raw: string) => push(token({ body: { stubs: [stub('loading', raw)], apply: true } }))
    await push1(V1)
    const opening = useCollabServer().openDirectConnection('loading', { deck: 'loading', space: 1 })
    await expect(push1(V2)).resolves.toEqual([{ slug: 'loading', action: 'republish', folderMissing: null, draft: 'updated' }])
    const open = await opening
    expect(open.document!.getText('codemirror').toString()).toBe(V2)
    await open.disconnect()
    expect(yDocUpdateToMarkdown((await useDraftStore().load('loading'))!)).toBe(V2)
  })

  it('push names a draft that failed to follow, and still follows the next decks', async () => {
    const both = (a: string, b: string) => push(token({ body: { stubs: [stub('first', a), stub('second', b)], apply: true } }))
    await both('---\ntitle: T\n---\n\n# a1', '---\ntitle: T\n---\n\n# b1')
    await (await useCollabServer().openDirectConnection('first', { deck: 'first', space: 1 })).disconnect()
    await (await useCollabServer().openDirectConnection('second', { deck: 'second', space: 1 })).disconnect()
    vi.spyOn(useStores().drafts, 'update').mockRejectedValueOnce(new Error('disk full'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(both('---\ntitle: T\n---\n\n# a2', '---\ntitle: T\n---\n\n# b2')).resolves.toMatchObject([{ slug: 'first', draft: 'failed' }, { slug: 'second', draft: 'updated' }])
    expect(yDocUpdateToMarkdown((await useDraftStore().load('second'))!)).toBe('---\ntitle: T\n---\n\n# b2')
    warn.mockRestore()
    expect(hasRoom('first')).toBe(false)
  })

  it('push refuses a version longer than a deck may be', async () => {
    await expect(push(token({ body: { stubs: [stub('long', 'x'.repeat(MAX_DECK_LENGTH + 1))], apply: true } }))).rejects.toMatchObject({ statusCode: 400 })
    expect(await testRows().select('decks', { slug: 'long' })).toEqual([])
  })

  it('push indexes the images of each version it writes, so the deck serves them', async () => {
    await push(token({ body: { stubs: [stub('illustrated', '---\ntitle: T\n---\n\n# I\n\n![](/images/team/a.png)')], apply: true } }))
    await push(token({ body: { stubs: [stub('illustrated', '---\ntitle: T\n---\n\n# I\n\n![](/images/team/b.png)')], apply: true } }))
    expect(await useMediaIndex().decksFor('images/team/a.png')).toEqual(['illustrated'])
    expect(await useMediaIndex().decksFor('images/team/b.png')).toEqual(['illustrated'])
  })

  it('push refuses an alias that is not a slug', async () => {
    await expect(push(token({ body: { stubs: [stub('probe', '# P', { registry: { alias: '../probe' } })], apply: true } }))).rejects.toMatchObject({ statusCode: 400 })
    expect(await testRows().select('decks', { slug: 'probe' })).toEqual([])
  })

  it('push creates a live deck whatever its registry entry says, and writes no frozen bundle', async () => {
    const registry = { alias: 'cold', lifecycle: 'frozen', frozenBundle: 'cold-2026' }
    await push(token({ body: { stubs: [stub('cold', V1, { registry })], apply: true } }))
    expect((await testRows().select('decks', { slug: 'cold' }))[0]).toMatchObject({ alias: 'cold', lifecycle: 'live', frozenBundle: null })
  })

  it('push leaves out a frozen or archived deck, its version and its alias', async () => {
    await seedDeck(testRows(), 'iced', { lifecycle: 'frozen', alias: 'iced', frozenBundle: 'iced-2026' })
    await seedDeck(testRows(), 'shelved', { lifecycle: 'archived' })
    await expect(push(token({ body: { stubs: [stub('iced', V1, { registry: { alias: 'iced-v2' } }), stub('shelved', '# no title'), stub('fresh', V1)], apply: true } })))
      .resolves
      .toEqual([
        { slug: 'iced', action: 'frozen', folderMissing: null },
        { slug: 'shelved', action: 'frozen', folderMissing: null },
        { slug: 'fresh', action: 'create', folderMissing: null },
      ])
    expect((await testRows().select('decks', { slug: 'iced' }))[0]).toMatchObject({ alias: 'iced', lifecycle: 'frozen', frozenBundle: 'iced-2026' })
    expect(await testRows().select('deckVersions', { deckSlug: 'iced' })).toEqual([])
    expect(await testRows().select('deckVersions', { deckSlug: 'shelved' })).toEqual([])
  })

  it('push refuses (409) an alias that brings into the directory a bundle name another deck answers to, in the batch or trashed', async () => {
    // The alias of the first stub is the bundle name of the second.
    const batch = [stub('first', V1, { registry: { alias: 'second' } }), stub('second', V1, { registry: { alias: 'second-alias' } })]
    for (const apply of [false, true])
      await expect(push(token({ body: { stubs: batch, apply } }))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    expect(await testRows().select('decks', { slug: 'first' })).toEqual([])

    await seedDeck(testRows(), 'binned-talk', { alias: 'binned-talk', frozenBundle: 'talk', deletedAt: NOW })
    await expect(push(token({ body: { stubs: [stub('talk', V1, { registry: { alias: 'talk' } })], apply: true } })))
      .rejects
      .toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    await expect(push(token({ body: { stubs: [stub('talk', V1)], apply: true } })))
      .resolves
      .toEqual([{ slug: 'talk', action: 'create', folderMissing: null }])
  })

  it('push refuses (409) a new slug that is the alias of another deck, and an alias that is the slug of another deck', async () => {
    await seedDeck(testRows(), 'bilan-2026', { alias: 'bilan' })
    await expect(push(token({ body: { stubs: [stub('bilan', V1)], apply: true } }))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    await expect(push(token({ body: { stubs: [stub('talk', V1, { registry: { alias: 'bilan-2026' } })], apply: true } })))
      .rejects
      .toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    expect(await testRows().select('decks', { slug: 'talk' })).toEqual([])
  })

  it('push gives an alias to one of two pushes that ask for it at once, and refuses the other (409)', async () => {
    const answers = await Promise.allSettled(['first', 'second'].map(slug => push(token({ body: { stubs: [stub(slug, V1, { registry: { alias: 'demo' } })], apply: true } }))))
    expect(answers.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(answers.find(({ status }) => status === 'rejected')).toMatchObject({ reason: { statusCode: 409, data: { reason: 'name-taken' } } })
    expect(await testRows().select('decks', { alias: 'demo' })).toHaveLength(1)
  })

  it('push refuses (409) an alias that is the slug of a deck the same batch creates, in either order', async () => {
    const created = stub('first', V1)
    const aliased = stub('second', V1, { registry: { alias: 'first' } })
    for (const stubs of [[created, aliased], [aliased, created]])
      await expect(push(token({ body: { stubs, apply: true } }))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    expect(await testRows().select('decks', { slug: 'first' })).toEqual([])
  })

  it('push refuses a plaintext access password', async () => {
    await expect(push(token({ body: { stubs: [stub('locked', '---\naccessPassword: hunter22\n---\n\n# L')], apply: true } })))
      .rejects
      .toMatchObject({ statusCode: 400 })
  })

  it('push files a created deck in the folder it names, and refuses a folder the instance lacks or a deck filed elsewhere', async () => {
    await expect(push(token({ body: { stubs: [stub('filed', '# F')], apply: true, folder: 'nowhere' } })))
      .rejects
      .toMatchObject({ statusCode: 400, statusMessage: 'No folder "nowhere"' })

    const { slug: folder } = await useProjectStore().create({ title: 'Équipe' })
    const raw = '---\ntitle: Filed\nstatus: public\nproject: ailleurs\n---\n\n# F'
    await expect(push(token({ body: { stubs: [stub('filed', raw)], apply: true, folder } })))
      .resolves
      .toEqual([{ slug: 'filed', action: 'create', folderMissing: null }])
    expect((await testRows().select('decks', { slug: 'filed' }))[0]).toMatchObject({ project: folder, status: 'public' })
    expect((await testRows().select('deckVersions', { deckSlug: 'filed' }))[0]!.raw).toBe(`---\ntitle: Filed\nstatus: public\nproject: ${folder}\n---\n\n# F`)
    await expect(push(token({ body: { stubs: [stub('filed', raw)], apply: true, folder } })))
      .resolves
      .toEqual([{ slug: 'filed', action: 'identical', folderMissing: null }])

    await push(token({ body: { stubs: [stub('elsewhere', '---\ntitle: T\n---\n\n# E')], apply: true } }))
    await expect(push(token({ body: { stubs: [stub('elsewhere', '---\ntitle: T\n---\n\n# E')], apply: true, folder } })))
      .rejects
      .toMatchObject({ statusCode: 400, statusMessage: `elsewhere: filed in no folder, move it to "${folder}" from the studio` })
    expect((await testRows().select('decks', { slug: 'elsewhere' }))[0]!.project).toBeNull()
  })

  it('push reports a folder of the trash as missing', async () => {
    await useProjectStore().create({ title: 'Jetée', slug: 'jetee' })
    await useProjectStore().softDelete('jetee')
    await expect(push(token({ body: { stubs: [stub('filed-in-trash', '---\ntitle: T\nproject: jetee\n---\n\n# T')], apply: false } })))
      .resolves
      .toEqual([{ slug: 'filed-in-trash', action: 'create', folderMissing: 'jetee' }])
  })

  it('pull answers the live decks without their access password', async () => {
    await push(token({ body: { stubs: [stub('shared', '---\ntitle: Shared\n---\n\n# S')], apply: true } }))
    const [deck, missing] = await pull(token({ query: { slugs: 'shared,unknown' } }))
    expect(deck).toMatchObject({ slug: 'shared', title: 'Shared', raw: '---\ntitle: Shared\n---\n\n# S' })
    expect(deck).not.toHaveProperty('accessPasswordHash')
    expect(missing).toBeNull()
  })

  it('theme-rename plans, then renames the column, the versions and the draft', async () => {
    await push(token({ body: { stubs: [stub('themed', '---\ntitle: T\ntheme: dsfr\n---\n\n# T')], apply: true } }))
    await testRows().insert('deckDrafts', { deckSlug: 'themed', ydoc: Buffer.from(markdownToYDocUpdate('---\ntheme: dsfr\n---\n\n# Draft')), updatedAt: NOW })
    const summary = [{ slug: 'themed', column: true, versions: 1, snapshots: 0, draft: true }]

    await expect(renameTheme(token({ body: { from: 'dsfr', to: 'harbor', apply: false } }))).resolves.toEqual(summary)
    expect((await testRows().select('decks', { slug: 'themed' }))[0]!.theme).toBe('dsfr')

    const log = vi.spyOn(console, 'info').mockImplementation(() => {})
    await expect(renameTheme(token({ body: { from: 'dsfr', to: 'harbor', apply: true } }))).resolves.toEqual(summary)
    expect(log).toHaveBeenCalledWith('[content] content-token renamed the theme dsfr to harbor in themed')
    log.mockRestore()
    expect((await testRows().select('decks', { slug: 'themed' }))[0]!.theme).toBe('harbor')
    expect((await testRows().select('deckVersions', { deckSlug: 'themed' }))[0]!.raw).toBe('---\ntitle: T\ntheme: harbor\n---\n\n# T')
    const [draft] = await testRows().select('deckDrafts', { deckSlug: 'themed' })
    expect(yDocUpdateToMarkdown(new Uint8Array(draft!.ydoc))).toBe('---\ntheme: harbor\n---\n\n# Draft')
    expect(draft!.updatedAt.getTime()).toBeGreaterThan(NOW.getTime())
  })
})
