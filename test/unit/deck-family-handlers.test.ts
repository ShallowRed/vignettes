import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listVisiblePresentations } from '../../layers/studio/server/utils/catalog'
import { useDraftStore, writeDraftText } from '../../layers/studio/server/utils/collab'
import { useInstanceStores, useStores } from '../../layers/studio/server/utils/db'
import { hashAccessPassword } from '../../layers/studio/server/utils/password'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { useDbContent, useDeckMeta, usePermissionStore, useProjectPermissionStore, useProjectStore } from '../../layers/studio/server/utils/sources'
import { yDocUpdateToMarkdown } from '../../layers/studio/shared/collab/ydoc'
import { anon, asUser, bearer, seedAccount, setupServerDb, stubH3Globals, testRows } from './helpers/server-db'

// The family routes: the guards of the metadata patch, the copy of a deck as a
// variant or a new edition, and the variants the viewer route offers.
stubH3Globals()
setupServerDb()

const { default: patchDeck } = await import('../../layers/studio/server/api/admin/decks/[slug].patch')
const { default: duplicate } = await import('../../layers/studio/server/api/presentations/[slug]/duplicate.post')
const { default: viewer } = await import('../../layers/studio/server/api/presentations/[slug]/viewer.get')
const { default: createToken } = await import('../../layers/studio/server/api/tokens/index.post')

const owner = (over: Record<string, unknown>) => asUser(1, 'boss', over)
const patch = (slug: string, body: Record<string, unknown>, query: Record<string, string> = {}) => patchDeck(owner({ params: { slug }, body, query }))

beforeEach(async () => {
  await seedAccount(1, 'boss', 'owner')
  await seedAccount(10, 'vi', 'viewer')
  await useProjectStore().create({ title: 'Client' })
  await useProjectStore().create({ title: 'Autre' })
  await useDbContent().writer.save({ slug: 'talk', raw: '---\ntitle: Talk\nstatus: public\nproject: client\n---\n\n# Talk\n', actor: 'unknown', accessFromText: true })
  await useDbContent().writer.save({ slug: 'other', raw: '---\ntitle: Other\nproject: autre\n---\n\n# Other\n', actor: 'unknown', accessFromText: true })
})

describe('the family fields of PATCH /api/admin/decks/:slug', () => {
  it('refuses a replacement by an unknown deck, by itself, or by a deck it replaces', async () => {
    await expect(patch('talk', { supersededBy: 'nope' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(patch('talk', { supersededBy: 'talk' })).rejects.toMatchObject({ statusCode: 400 })
    await patch('other', { supersededBy: 'talk' })
    await expect(patch('talk', { supersededBy: 'other' })).rejects.toMatchObject({ statusCode: 400 })
  })

  it('keeps a family inside one folder', async () => {
    await patch('talk', { family: 'Conf' })
    await expect(patch('other', { family: 'Conf' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(patch('other', { family: 'Conf', project: 'client' })).resolves.toMatchObject({ family: 'Conf', project: 'client' })
    // Moving one member to another folder would split the family.
    await expect(patch('other', { project: 'autre' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(patch('other', { project: 'autre', family: null })).resolves.toMatchObject({ project: 'autre', family: undefined })
  })
})

describe('a deck of a space that does not publish', () => {
  beforeEach(() => useInstanceStores().spaces.setPublishes(1, false))
  const row = async (slug: string) => (await testRows().select('decks', { slug }))[0]

  it('refuses a status other than private and a password, dry run included, and writes nothing', async () => {
    const before = await row('talk')
    for (const body of [{ status: 'public' }, { status: 'semi-private' }, { accessPassword: 'open-sesame' }, { status: 'public', alias: 'talk-v2' }]) {
      for (const query of [{}, { 'dry-run': '' }] as Record<string, string>[])
        await expect(patch('talk', body, query)).rejects.toMatchObject({ statusCode: 409, data: { reason: 'space-private' } })
    }
    await expect(row('talk')).resolves.toEqual(before)
  })

  it('takes its other settings, sent with the private status', async () => {
    await expect(patch('talk', { status: 'private', accessPassword: null, alias: 'talk-v2' })).resolves.toMatchObject({ status: 'private', alias: 'talk-v2' })
  })

  it('has a private copy', async () => {
    await expect(duplicate(owner({ params: { slug: 'talk' }, body: { slug: 'talk-2', mode: 'edition' } }))).resolves.toMatchObject({ status: 'private' })
    await expect(row('talk-2')).resolves.toMatchObject({ status: 'private', accessPasswordHash: null })
  })
})

describe('the alias and the lifecycle of PATCH /api/admin/decks/:slug', () => {
  it('refuses the lifecycle and the frozen bundle, which the freeze and the unfreeze write', async () => {
    await expect(patch('talk', { lifecycle: 'frozen' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(patch('talk', { frozenBundle: 'talk-2026' })).rejects.toMatchObject({ statusCode: 400 })
    expect(await useDeckMeta().get('talk')).toMatchObject({ lifecycle: 'live', frozenBundle: undefined })
  })

  it('gives an alias to one of two decks that ask for it at once, and refuses the other', async () => {
    const answers = await Promise.allSettled(['talk', 'other'].map(slug => patch(slug, { alias: 'demo' })))
    expect(answers.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(answers.find(({ status }) => status === 'rejected')).toMatchObject({ reason: { statusCode: 409, data: { reason: 'name-taken' } } })
  })

  it('accepts only a slug as alias', async () => {
    await expect(patch('talk', { alias: '../probe' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(patch('talk', { alias: 'talk_v2' })).resolves.toMatchObject({ alias: 'talk_v2' })
  })

  it('refuses to change the alias of a frozen or archived deck', async () => {
    await patch('talk', { alias: 'talk' })
    for (const lifecycle of ['frozen', 'archived'] as const) {
      await useDeckMeta().update('talk', { lifecycle })
      for (const alias of ['talk-v2', null])
        await expect(patch('talk', { alias })).rejects.toMatchObject({ statusCode: 409, data: { reason: 'frozen' } })
      await expect(patch('talk', { alias: 'talk', status: 'private' })).resolves.toMatchObject({ alias: 'talk', status: 'private' })
    }
  })

  it('refuses an alias that brings into the directory a bundle name another deck answers to, trashed or not', async () => {
    // The metadata store holds what the route refuses: an alias equal to another slug.
    await useDeckMeta().update('other', { alias: 'talk' })
    await expect(patch('talk', { alias: 'talk-v2' })).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    await useDeckMeta().update('other', { alias: null })
    await expect(patch('talk', { alias: 'talk-v2' })).resolves.toMatchObject({ alias: 'talk-v2' })

    await useDbContent().writer.save({ slug: 'old', raw: '---\ntitle: Old\n---\n\n# Old\n', actor: 'unknown', accessFromText: true })
    await useDeckMeta().update('old', { alias: 'old', frozenBundle: 'other' })
    await useDeckMeta().softDelete('old')
    await expect(patch('other', { alias: 'other-alias' })).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    expect((await useDeckMeta().get('other'))?.alias).toBeUndefined()
  })

  it('refuses an alias that is the slug or the alias of another deck', async () => {
    await expect(patch('talk', { alias: 'other' })).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    await patch('other', { alias: 'shared' })
    await expect(patch('talk', { alias: 'shared' })).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
    expect((await useDeckMeta().get('talk'))?.alias).toBeUndefined()
  })
})

describe('the unlisted field of PATCH /api/admin/decks/:slug', () => {
  it('accepts and ignores it: the public deck stays in the public catalog', async () => {
    await expect(patch('talk', { unlisted: true, alias: 'talk-v2' })).resolves.toMatchObject({ alias: 'talk-v2', status: 'public' })
    expect((await listVisiblePresentations(anon())).map(deck => deck.slug)).toContain('talk')
  })
})

describe('the folder of PATCH /api/admin/decks/:slug', () => {
  it('refuses a move to a folder that does not exist', async () => {
    await expect(patch('talk', { project: 'nowhere' })).rejects.toMatchObject({ statusCode: 400 })
  })

  it('saves a deck published under a folder that was never created', async () => {
    await useDbContent().writer.save({ slug: 'orphan', raw: '---\ntitle: Orphan\nproject: nowhere\n---\n\n# Orphan\n', actor: 'unknown', accessFromText: true })
    await expect(patch('orphan', { project: 'nowhere', status: 'private' })).resolves.toMatchObject({ project: 'nowhere', status: 'private' })
  })
})

describe('the guards of PATCH /api/admin/decks/:slug for a token and a session', () => {
  let lines: string[]
  let secret: string
  const viaToken = (slug: string, body: unknown, query: Record<string, string> = {}) =>
    patchDeck(bearer(secret, { method: 'PATCH', path: `/api/admin/decks/${slug}`, params: { slug }, body, query, ip: '203.0.113.7' }))

  beforeEach(async () => {
    resetRateLimits()
    secret = (await createToken(owner({ method: 'POST', path: '/api/tokens', body: { name: 'CLI', scope: 'write' } }))).secret
    lines = []
    vi.spyOn(console, 'info').mockImplementation((line: string) => void lines.push(line))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('answers 404 for a deck without a row, without a managed row, or in the trash, and leaves the row as it is', async () => {
    await writeDraftText('wip', '# Work in progress')
    await useDeckMeta().softDelete('other')
    for (const slug of ['nope', 'wip', 'other'])
      await expect(patch(slug, { status: 'public' })).rejects.toMatchObject({ statusCode: 404 })
    expect(await useDeckMeta().get('nope')).toBeNull()
    expect(await useDeckMeta().get('wip')).toMatchObject({ managed: false, status: 'private', family: undefined })
    await useDeckMeta().restore('other')
    expect(await useDeckMeta().get('other')).toMatchObject({ status: 'private', family: undefined })
  })

  it('answers a dry run as the write, refusals included, without writing the row nor the log', async () => {
    const before = await useDeckMeta().get('talk')
    await expect(patch('talk', { family: 'Conf', project: 'autre', status: 'private' }, { 'dry-run': '' }))
      .resolves
      .toMatchObject({ slug: 'talk', family: 'Conf', project: 'autre', status: 'private' })
    await expect(viaToken('talk', { family: 'Conf', project: null }, { 'dry-run': '' })).resolves.toEqual({ slug: 'talk', family: 'Conf' })
    await expect(viaToken('talk', { project: 'nowhere' }, { 'dry-run': '' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(viaToken('talk', { status: 'private' }, { 'dry-run': '' })).rejects.toMatchObject({ statusCode: 403 })
    await expect(patch('talk', { accessPassword: 'open-sesame' }, { 'dry-run': '' })).resolves.toMatchObject({ accessPasswordHash: undefined })
    expect(await useDeckMeta().get('talk')).toEqual(before)
    expect(lines).toEqual([])
  })

  it('ignores unlisted from a token, as from a session', async () => {
    await expect(viaToken('talk', { unlisted: true, alias: 'talk-v2' })).resolves.toEqual({ slug: 'talk', project: 'client', alias: 'talk-v2' })
  })

  it('answers a token the slug and the fields a token changes, and a session the row', async () => {
    await useDeckMeta().update('talk', { alias: 'talk-v2', accessPasswordHash: await hashAccessPassword('open-sesame') })
    const answer = await viaToken('talk', { family: 'Conf', variantLabel: 'FR' })
    expect(answer).toEqual({ slug: 'talk', project: 'client', alias: 'talk-v2', family: 'Conf', variantLabel: 'FR' })
    await expect(patch('talk', { variantLabel: 'EN' })).resolves.toMatchObject({ alias: 'talk-v2', status: 'public', managed: true, accessPasswordHash: expect.any(String) })
  })

  it('names the session or the token in the catalog and the security lines, never the secret', async () => {
    await patch('talk', { status: 'private', alias: 'talk-v2' })
    await viaToken('other', { project: 'client', alias: 'other-v2', family: 'Conf', supersededBy: 'talk' })
    const prefix = secret.slice(0, 12)
    expect(lines).toEqual([
      '[security] deck-status-change deck=talk from=public to=private by boss from 127.0.0.1',
      '[catalog] boss set talk: alias=talk-v2',
      `[security] deck-folder-change deck=other from=autre to=client by "boss via ${prefix}" from 203.0.113.7`,
      `[catalog] boss via ${prefix} set other: alias=other-v2 family=Conf supersededBy=talk`,
    ])
    expect(lines.join('\n')).not.toContain(secret)
  })
})

describe('copying a deck (POST /api/presentations/:slug/duplicate)', () => {
  const copy = (body: Record<string, unknown>, slug = 'talk') => duplicate(owner({ params: { slug }, body }))

  it('creates a variant beside the source, in its family, with its access', async () => {
    const created = await copy({ slug: 'talk-en', mode: 'variant', title: 'Talk EN', variantLabel: 'EN', sourceVariantLabel: 'FR' })
    expect(created).toMatchObject({ slug: 'talk-en', title: 'Talk EN', status: 'public', project: 'client', family: 'Talk', variantLabel: 'EN', published: false })
    expect(await useDeckMeta().get('talk')).toMatchObject({ family: 'Talk', variantLabel: 'FR' })
    const draft = yDocUpdateToMarkdown((await useDraftStore().load('talk-en'))!)
    expect(draft).toContain('title: Talk EN')
    expect(draft).toContain('# Talk')
  })

  it('creates a new edition that replaces the source', async () => {
    await copy({ slug: 'talk-2027', mode: 'edition' })
    expect(await useDeckMeta().get('talk')).toMatchObject({ supersededBy: 'talk-2027' })
    expect(await useDeckMeta().get('talk-2027')).toMatchObject({ title: 'Talk', supersededBy: undefined })
  })

  it('copies the draft of a deck never published', async () => {
    await writeDraftText('wip', '# Work in progress')
    await useDeckMeta().update('wip', { title: 'WIP' })
    await copy({ slug: 'wip-2', mode: 'variant', variantLabel: 'B' }, 'wip')
    expect(yDocUpdateToMarkdown((await useDraftStore().load('wip-2'))!)).toContain('# Work in progress')
  })

  it('answers 409 when another write created the draft of the copy meanwhile', async () => {
    vi.spyOn(useStores().drafts, 'create').mockResolvedValueOnce(false)
    await expect(copy({ slug: 'talk-copy', mode: 'variant' })).rejects.toMatchObject({ statusCode: 409 })
  })

  it('refuses a taken slug, a malformed body, and a read-only account', async () => {
    await expect(copy({ slug: 'other', mode: 'variant' })).rejects.toMatchObject({ statusCode: 409 })
    await expect(copy({ slug: 'x', mode: 'clone' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(duplicate(asUser(10, 'vi', { params: { slug: 'talk' }, body: { slug: 'x', mode: 'variant' } }))).rejects.toMatchObject({ statusCode: 403 })
  })

  it('refuses a slug that is the alias of another deck', async () => {
    await patch('other', { alias: 'talk-2027' })
    await expect(copy({ slug: 'talk-2027', mode: 'edition' })).rejects.toMatchObject({ statusCode: 409, data: { reason: 'name-taken' } })
  })

  it('gives an account without a global role a private copy, which an owner or an editor opens', async () => {
    await useProjectPermissionStore().set('client', 10, 'editor', 'boss')
    await useDeckMeta().update('talk', { accessPasswordHash: await hashAccessPassword('open-sesame') })
    const created = await duplicate(asUser(10, 'vi', { params: { slug: 'talk' }, body: { slug: 'talk-vi', mode: 'variant' } }))
    expect(created).toMatchObject({ slug: 'talk-vi', status: 'private', project: 'client' })
    expect((await useDeckMeta().get('talk-vi'))?.accessPasswordHash).toBeUndefined()
  })

  it('answers a visitor the same way for an unknown deck and a private one', async () => {
    const body = { slug: 'x', mode: 'variant' }
    await expect(duplicate(anon({ params: { slug: 'nope' }, body }))).rejects.toMatchObject({ statusCode: 401 })
    await expect(duplicate(anon({ params: { slug: 'other' }, body }))).rejects.toMatchObject({ statusCode: 401 })
  })

  it('refuses a source with nothing to copy', async () => {
    await useDeckMeta().update('empty', { title: 'Empty' })
    await expect(copy({ slug: 'empty-2', mode: 'variant', variantLabel: 'B' }, 'empty')).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('the variants the viewer route offers', () => {
  it('lists the family members the visitor may open, and nothing else to a visitor', async () => {
    await patch('talk', { family: 'Conf', variantLabel: 'FR' })
    await useDbContent().writer.save({ slug: 'talk-en', raw: '---\ntitle: Talk EN\nstatus: public\nproject: client\n---\n\n# EN\n', actor: 'unknown', accessFromText: true })
    await patch('talk-en', { family: 'Conf', variantLabel: 'EN' })
    await useDbContent().writer.save({ slug: 'talk-secret', raw: '---\ntitle: Secret\nproject: client\n---\n\n# S\n', actor: 'unknown', accessFromText: true })
    await patch('talk-secret', { family: 'Conf', variantLabel: 'Interne' })

    const seen = await viewer(anon({ params: { slug: 'talk' } }))
    expect(seen).toEqual({
      canEdit: false,
      signedIn: false,
      publicDeck: true,
      canReadComments: false,
      canComment: false,
      currentUserId: null,
      versionId: null,
      variants: [{ slug: 'talk', alias: null, title: 'Talk', variantLabel: 'FR' }, { slug: 'talk-en', alias: null, title: 'Talk EN', variantLabel: 'EN' }],
    })

    await usePermissionStore().set('talk-secret', 10, 'viewer', 'boss')
    const granted = await viewer(asUser(10, 'vi', { params: { slug: 'talk' } }))
    expect(granted.variants.map(v => v.slug)).toEqual(['talk', 'talk-en', 'talk-secret'])

    // A variant still unpublished has no page: neither the owner nor a
    // collaborator holding an editor grant on it gets it.
    await duplicate(owner({ params: { slug: 'talk' }, body: { slug: 'talk-de', mode: 'variant', variantLabel: 'DE' } }))
    const mine = await viewer(owner({ params: { slug: 'talk' } }))
    expect(mine.variants.map(v => v.slug)).toEqual(['talk', 'talk-en', 'talk-secret'])
    await usePermissionStore().set('talk-de', 10, 'editor', 'boss')
    const collaborator = await viewer(asUser(10, 'vi', { params: { slug: 'talk' } }))
    expect(collaborator.variants.map(v => v.slug)).toEqual(['talk', 'talk-en', 'talk-secret'])
  })

  it('tells whoever may edit whether the deck has a published version', async () => {
    await expect(viewer(owner({ params: { slug: 'talk' } }))).resolves.toMatchObject({ canEdit: true, published: true })
    await duplicate(owner({ params: { slug: 'talk' }, body: { slug: 'talk-draft', mode: 'variant', variantLabel: 'B' } }))
    await expect(viewer(owner({ params: { slug: 'talk-draft' } }))).resolves.toMatchObject({ canEdit: true, published: false })
    await expect(viewer(anon({ params: { slug: 'talk-draft' } }))).resolves.not.toHaveProperty('published')
  })

  it('offers nothing on a trashed or frozen deck', async () => {
    await patch('talk', { family: 'Conf', variantLabel: 'FR' })
    await useDeckMeta().softDelete('talk')
    await expect(viewer(owner({ params: { slug: 'talk' } }))).resolves.toEqual({
      canEdit: false,
      signedIn: true,
      publicDeck: false,
      canReadComments: false,
      canComment: false,
      currentUserId: 1,
      versionId: null,
      variants: [],
    })
    await useDeckMeta().restore('talk')
    await useDeckMeta().update('talk', { lifecycle: 'frozen' })
    await expect(viewer(owner({ params: { slug: 'talk' } }))).resolves.toMatchObject({ canEdit: false })
  })
})
