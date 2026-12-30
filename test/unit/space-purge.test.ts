import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import type { Command } from './helpers/fake-bucket'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { S3Client } from '@aws-sdk/client-s3'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TABLE_OWNERS } from '../../layers/studio/server/db/ownership'
import { ErasedSpaceError } from '../../layers/studio/server/db/ports'
import { markdownToYDocUpdate } from '../../layers/studio/shared/collab/ydoc'
import { closedLongBefore, erasedLongBefore } from '../../layers/studio/shared/spaces'
import { ADAPTERS, NOW, useAdapter } from './helpers/adapters'
import { fakeBucket } from './helpers/fake-bucket'
import { stubH3Globals } from './helpers/server-db'

// The end of the closed spaces and accounts, on PostgreSQL, the one database
// that takes a second space.
stubH3Globals()
const fixture = vi.hoisted(() => ({ inSpace: undefined as unknown as (space: number) => SpaceStores, instance: undefined as unknown as InstanceStores }))
const { currentSpace, withSpace } = await import('../../layers/studio/server/utils/space')
vi.mock('../../layers/studio/server/utils/db', () => ({
  useStores: () => fixture.inSpace(currentSpace()),
  useInstanceStores: () => fixture.instance,
}))
const { eraseMedia, eraseSpaceMedia } = await import('../../layers/studio/server/utils/media-store')
const { purgeSpaces } = await import('../../layers/studio/server/utils/space-purge')
const { inviteToSpace } = await import('../../layers/studio/server/utils/users')

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const [EVE, EDI, ZOE] = [987_654_321, 6, 7]
const DAY = 24 * 60 * 60 * 1000
const START = new Date('2026-12-29T10:00:00Z')
const after = (days: number) => new Date(START.getTime() + days * DAY)
const SPACE_TABLES = TABLE_OWNERS.filter(entry => entry.owner === 'space').map(entry => entry.table)
const SETTINGS = {
  NUXT_SPACE_PURGE: '20',
  NUXT_SPACE_ADDRESSES: '1',
  NUXT_PURGE_HEARTBEAT_URL: 'https://monitor.example/signal',
  NUXT_FROZEN_S3_BUCKET: 'instance',
  NUXT_FROZEN_S3_ACCESS_KEY_ID: 'key',
  NUXT_FROZEN_S3_SECRET_ACCESS_KEY: 'secret',
  NUXT_SPACES_S3_BUCKET: 'spaces',
  NUXT_SPACES_S3_ACCESS_KEY_ID: 'key',
  NUXT_SPACES_S3_SECRET_ACCESS_KEY: 'secret',
}
const spaces = () => db.instance.spaces
const accounts = () => db.instance.accounts
const purge = () => db.instance.purge
const erased = async (id: number) => (await spaces().state(id)).erased
const exists = async (id: number) => await accounts().getAccount(id) !== null

let personal: number
let team: number
let objects: Record<string, string>
let commands: Command[]
const signal = vi.fn(async () => ({ ok: true, status: 200 }))

/** Opens a bucket that holds these objects, for every command of the server. */
function serveBucket(over?: { keepOnDelete?: boolean, pageSize?: number }) {
  commands = []
  const bucket = fakeBucket('spaces', commands, objects, over)
  vi.spyOn(S3Client.prototype, 'send').mockImplementation((command: any) => {
    expect(command.input.Bucket).toBe('spaces')
    return bucket.send(command) as any
  })
}

/** Runs the task at a date. */
async function runAt(days: number): Promise<void> {
  vi.setSystemTime(after(days))
  await purgeSpaces()
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: START })
  for (const [name, value] of Object.entries(SETTINGS))
    vi.stubEnv(name, value)
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  signal.mockClear()
  vi.stubGlobal('fetch', signal)
  objects = {}
  serveBucket()
  fixture.inSpace = db.inSpace
  fixture.instance = db.instance
  await db.rows.insert('users', [
    { id: EVE, login: 'eve-martin', name: 'Ève Martin', email: 'eve@example.org', avatarUrl: 'https://img.example/eve-martin', providerId: String(EVE), createdAt: NOW, lastLoginAt: NOW },
    { id: EDI, login: 'edi', email: 'edi@example.org', providerId: '6', createdAt: NOW, lastLoginAt: NOW },
    { id: ZOE, login: 'zoe', email: 'zoe@example.org', providerId: '7', createdAt: NOW, lastLoginAt: NOW },
  ])
  personal = (await spaces().open({ slug: 'perso', name: 'Ève Martin', kind: 'personal', account: EVE })).id
  team = (await spaces().open({ slug: 'equipe', name: 'Équipe', kind: 'team', account: EDI })).id
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})
afterAll(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

/** Writes a row of each table of a space, by an account and about it. */
async function fill(space: number, id: number, login: string): Promise<void> {
  const rows = db.rowsIn(space)
  const at = { createdAt: NOW, updatedAt: NOW }
  const grant = { userId: id, role: 'viewer', grantedBy: login, grantedById: id, createdAt: NOW }
  await db.inSpace(space).members.join(id, 'viewer')
  await rows.insert('projects', { slug: 'dossier', title: 'Dossier', ...at })
  await rows.insert('decks', { slug: 'bilan', title: 'Bilan', project: 'dossier', ...at })
  const [version] = await rows.insert('deckVersions', { deckSlug: 'bilan', raw: '# Bilan', publishedBy: login, publishedById: id, publishedAt: NOW })
  const [thread] = await rows.insert('commentThreads', { deckSlug: 'bilan', versionId: version!.id, versionNumber: 1, slideIndexH: 0, authorUserId: id, authorLogin: login, resolvedByUserId: id, resolvedByLogin: login, ...at })
  await rows.insert('commentMessages', { threadId: thread!.id, body: 'À revoir', authorUserId: id, authorLogin: login, ...at })
  await rows.insert('deckDraftSnapshots', { deckSlug: 'bilan', raw: '# Bilan', authors: [login, 'zoe'], authorIds: [id, ZOE], createdAt: NOW })
  await rows.insert('deckDrafts', { deckSlug: 'bilan', ydoc: new Uint8Array([1]) as any, updatedAt: NOW })
  await rows.insert('deckAliases', { alias: 'ancien', deckSlug: 'bilan' })
  await rows.insert('deckPermissions', { deckSlug: 'bilan', ...grant })
  await rows.insert('projectPermissions', { projectSlug: 'dossier', ...grant })
  await rows.insert('deckMedia', { mediaName: 'a.png', deckSlug: 'bilan', createdAt: NOW })
  await rows.insert('spaceMedia', { mediaName: 'a.png', bytes: 10, createdAt: NOW })
}

/** Every row of a space, by table. */
async function contentOf(space: number): Promise<Record<string, any[]>> {
  return Object.fromEntries(await Promise.all(SPACE_TABLES.map(async table => [table, await db.rowsIn(space).select(table)])))
}
const spaceRow = async (id: number) => (await db.rows.select('spaces', { id }))[0]!

describe('an erased space', () => {
  it('leaves no row but its own, and changes no row of another space', async () => {
    const other = (await spaces().open({ slug: 'autre', name: 'Autre', kind: 'team', account: EDI })).id
    for (const space of [team, other])
      await fill(space, EVE, 'eve-martin')
    const before = await contentOf(other)
    for (const table of SPACE_TABLES)
      expect((await contentOf(team))[table], table).not.toHaveLength(0)
    await spaces().setPublishes(team, true)
    await spaces().close(team, EDI)
    await runAt(31)

    expect(Object.values(await contentOf(team)).flat()).toEqual([])
    expect(await spaceRow(team)).toMatchObject({ id: team, slug: 'equipe', name: '', kind: 'team', publishes: false, suspensionReason: null, createdBy: null, closingAt: START, purgingAt: after(31), purgedAt: null })
    expect(await contentOf(other)).toEqual(before)
    expect(vi.mocked(console.info).mock.calls).toEqual([[`[purge] space ${team} erased (decks: 1)`]])
    expect(signal).toHaveBeenCalledExactlyOnceWith('https://monitor.example/signal', expect.objectContaining({ method: 'POST' }))
  })

  it('takes no row and never reopens, through any store that writes', async () => {
    await spaces().close(team, EDI)
    await runAt(31)
    const stores = db.inSpace(team)
    const before = [await contentOf(team), await spaceRow(team)]
    const writes: [string, () => Promise<unknown>][] = [
      ['reopen', () => spaces().reopen(team, EDI)],
      ['close', () => spaces().close(team, EDI)],
      ['rename', () => spaces().rename(team, 'nouveau', 'Nouveau')],
      ['setPublishes', () => spaces().setPublishes(team, true)],
      ['setLimits', () => spaces().setLimits(team, { deckLimit: 5 })],
      ['setSuspension', () => spaces().setSuspension(team, 'Hameçonnage')],
      ['join', () => stores.members.join(EDI, 'viewer')],
      ['invite', () => stores.members.invite({ userId: EDI, role: 'viewer', invitedAs: null, grantedBy: 'unknown' })],
      ['setRole', () => stores.members.setRole(EDI, 'owner')],
      ['leave', () => stores.members.leave(EDI)],
      ['folder', () => stores.projects.create({ title: 'Dossier' })],
      ['folder rename', () => stores.projects.rename('dossier', 'autre')],
      ['folder grant', () => stores.projectGrants.set('dossier', EDI, 'viewer', 'unknown')],
      ['image', () => stores.mediaIndex.reserve('a.png', 10)],
      ['deck', () => stores.content.writer.save({ slug: 'bilan', raw: '# Bilan', actor: 'unknown', accessFromText: false })],
      ['import', () => stores.archive.apply([{ kind: 'project', project: { slug: 'dossier', title: 'Dossier' } } as any], { by: 'content-import', at: NOW })],
      ['rewrite', () => stores.rewrites.rewrite(() => ({}), { migration: 'nouvelle' })],
    ]
    for (const [name, write] of writes)
      await expect(write(), name).rejects.toBeInstanceOf(ErasedSpaceError)
    expect([await contentOf(team), await spaceRow(team)]).toEqual(before)
    expect((await spaces().list()).map(space => space.id)).toEqual([1, personal])
    await expect(spaces().open({ slug: 'equipe', name: 'Équipe', kind: 'team', account: ZOE })).rejects.toThrow('belongs to another space')
  })
})

describe('the condition of a space', () => {
  it('holds from the end of the thirty days, and only for a closed space', async () => {
    await spaces().close(team, EDI)
    await runAt(30)
    await expect(erased(team)).resolves.toBe(false)
    await runAt(30.01)
    await expect(erased(team)).resolves.toBe(true)
    await expect(erased(personal)).resolves.toBe(false)
    await expect(erased(1)).resolves.toBe(false)
  })

  it('is read again when the space is erased', async () => {
    await spaces().close(team, EDI)
    const before = closedLongBefore(after(31))
    await expect(purge().due(before)).resolves.toEqual({ spaces: [team], accounts: [] })
    await spaces().reopen(team, EDI)
    await expect(purge().eraseSpace(team, before)).resolves.toBeNull()
    await expect(erased(team)).resolves.toBe(false)
  })

  it('leaves the first space, a suspended one, and one that only a suspended owner could reopen', async () => {
    await db.rows.update('spaces', { closingAt: START }, { id: 1 })
    await spaces().close(personal, EVE)
    await spaces().setSuspension(personal, 'Hameçonnage')
    await spaces().close(team, EDI)
    await accounts().setSuspension(EDI, 'Hameçonnage')
    await runAt(31)
    for (const id of [1, personal, team])
      await expect(erased(id), String(id)).resolves.toBe(false)
    // Another open owner could have reopened the team.
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await runAt(32)
    await expect(erased(team)).resolves.toBe(true)
  })

  it('waits thirty more days after the end of a suspension', async () => {
    await spaces().close(team, EDI)
    await spaces().setSuspension(team, 'Hameçonnage')
    vi.setSystemTime(after(40))
    await spaces().setSuspension(team, null)
    await runAt(69)
    await expect(erased(team)).resolves.toBe(false)
    await runAt(71)
    await expect(erased(team)).resolves.toBe(true)
  })
})

describe('an erased account', () => {
  it('takes its personal space, and leaves neither its number nor its name in a team', async () => {
    for (const space of [team, 1])
      await fill(space, EVE, 'eve-martin')
    await fill(personal, EDI, 'edi')
    await db.rows.insert('personalTokens', { userId: EVE, name: 'Portable', tokenHash: 'h', prefix: 'p', scope: 'read', createdAt: NOW, expiresAt: after(90) })
    await db.rows.update('spaces', { createdBy: EVE }, { id: team })
    await accounts().close(EVE)
    await runAt(31)

    await expect(exists(EVE)).resolves.toBe(false)
    expect(await spaceRow(personal)).toMatchObject({ slug: 'perso', name: '', kind: 'personal', createdBy: null, closingAt: START, purgingAt: after(31) })
    expect(Object.values(await contentOf(personal)).flat()).toEqual([])
    const instance = await Promise.all(TABLE_OWNERS.filter(entry => entry.owner === 'instance').map(({ table }) => db.rows.select(table)))
    const kept = JSON.stringify([instance, await contentOf(team), await contentOf(1)])
    for (const trace of [String(EVE), 'eve-martin', 'Ève Martin', 'eve@example.org'])
      expect(kept, trace).not.toContain(trace)
    const { decks, deckVersions, commentMessages, deckDraftSnapshots } = await contentOf(team)
    expect([decks, deckVersions, commentMessages].map(rows => rows!.length)).toEqual([1, 1, 1])
    expect(deckDraftSnapshots![0]).toMatchObject({ authors: ['', 'zoe'], authorIds: [null, ZOE] })
    // The same person starts again without a space.
    const { id } = await accounts().upsertOAuthLogin({ provider: 'github', providerId: String(EVE), login: 'eve-martin', email: 'eve@example.org' })
    await expect(accounts().spaces(id)).resolves.toEqual([])
    await expect(spaces().open({ slug: 'eve', name: 'Ève', kind: 'personal', account: id })).resolves.toMatchObject({ slug: 'eve' })
  })

  it('waits while it is suspended, without a space of its own too', async () => {
    await db.inSpace(team).members.join(ZOE, 'viewer')
    await accounts().close(ZOE)
    await accounts().setSuspension(ZOE, 'Hameçonnage')
    await runAt(31)
    await expect(exists(ZOE)).resolves.toBe(true)
  })

  it('waits with its personal space while it is suspended, or owns a suspended space', async () => {
    await db.inSpace(team).members.setRole(EVE, 'owner')
    await accounts().close(EVE)
    await accounts().setSuspension(EVE, 'Hameçonnage')
    await runAt(31)
    await expect(Promise.all([exists(EVE), erased(personal)])).resolves.toEqual([true, false])

    await db.rows.update('users', { suspensionReason: null }, { id: EVE })
    await spaces().setSuspension(team, 'Hameçonnage')
    await runAt(32)
    await expect(Promise.all([exists(EVE), erased(personal)])).resolves.toEqual([true, false])

    await spaces().setSuspension(team, null)
    await runAt(33)
    await expect(Promise.all([exists(EVE), erased(personal), erased(team)])).resolves.toEqual([false, true, false])
  })

  it('leaves alone the closed personal space of an open account that owns a suspended team', async () => {
    await db.inSpace(team).members.setRole(EVE, 'owner')
    await spaces().setSuspension(team, 'Hameçonnage')
    await spaces().close(personal, EVE)
    await runAt(31)
    await expect(Promise.all([exists(EVE), erased(personal)])).resolves.toEqual([true, true])
  })

  it('waits for a team closed later that it alone can reopen', async () => {
    await spaces().close(team, EDI)
    await accounts().close(EDI)
    await db.rows.update('spaces', { closingAt: after(20) }, { id: team })
    await runAt(31)
    await expect(exists(EDI)).resolves.toBe(true)
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await runAt(32)
    await expect(Promise.all([exists(EDI), erased(team)])).resolves.toEqual([false, false])
  })

  it('stays when the person reopened it since the list, and tells a later reopening that it is gone', async () => {
    await spaces().close(personal, EVE)
    await accounts().close(EVE)
    const before = closedLongBefore(after(31))
    vi.setSystemTime(after(31))
    await expect(purge().due(before)).resolves.toEqual({ spaces: [], accounts: [EVE] })
    await expect(accounts().reopen(EVE)).resolves.toBe(true)
    await expect(purge().eraseAccount(EVE, before)).resolves.toBeNull()
    // The space it had closed apart has its thirty days again.
    await expect(spaces().state(personal)).resolves.toMatchObject({ closing: after(31), erased: false })

    await accounts().close(EVE)
    await runAt(62)
    await expect(accounts().reopen(EVE)).resolves.toBe(false)
  })
})

describe('an invited account', () => {
  const invite = async (handle: string) => (await accounts().invite({ provider: 'google', handle })).id

  it('goes after thirty days when it belongs to no space, and is not suspended', async () => {
    const [alone, member, suspended] = [await invite('ann@example.org'), await invite('bob@example.org'), await invite('cat@example.org')]
    await db.inSpace(team).members.invite({ userId: member, role: 'viewer', invitedAs: 'bob@example.org', grantedBy: 'unknown' })
    await accounts().setSuspension(suspended, 'Hameçonnage')
    await runAt(29)
    await expect(exists(alone)).resolves.toBe(true)
    await runAt(31)
    await expect(Promise.all([alone, member, suspended, ZOE].map(exists))).resolves.toEqual([false, true, true, true])
  })

  it('goes with the last space that invited it, in the same run', async () => {
    const member = await invite('bob@example.org')
    await db.inSpace(team).members.invite({ userId: member, role: 'viewer', invitedAs: 'bob@example.org', grantedBy: 'unknown' })
    await spaces().close(team, EDI)
    await runAt(31)
    await expect(exists(member)).resolves.toBe(false)
  })

  it('comes back when a space invites it while it goes', async () => {
    const gone = await invite('ann@example.org')
    const { invite: find } = accounts()
    vi.spyOn(accounts(), 'invite').mockImplementationOnce(async (handle) => {
      const found = await find(handle)
      await accounts().remove(gone)
      return found
    })
    const invited = await withSpace(team, () => inviteToSpace({ provider: 'google', handle: 'ann@example.org' }, { role: 'viewer', by: 'unknown' }))
    expect(invited).toMatchObject({ login: 'ann@example.org', joined: true })
    expect(invited.id).not.toBe(gone)
  })
})

describe('the images of an erased space', () => {
  it('go ten days after its rows, and those of the spaces beside it stay', async () => {
    const [other] = await db.rows.insert('spaces', { id: team * 10, slug: 'dix', name: 'Dix' })
    const kept = [`spaces/${other!.id}/media/a.png`, `spaces/${personal}/media/a.png`, `spaces/${team}/other/a.png`, 'media/a.png']
    objects = Object.fromEntries([`spaces/${team}/media/a.png`, `spaces/${team}/media/b.png`, ...kept].map(key => [key, 'image']))
    serveBucket()
    await spaces().close(team, EDI)
    await runAt(31)
    await runAt(40)
    expect(commands).toEqual([])
    await runAt(41.01)
    expect(Object.keys(objects)).toEqual(kept)
    expect(await spaceRow(team)).toMatchObject({ purgedAt: after(41.01) })
    await expect(purge().pendingImages(erasedLongBefore(after(60)))).resolves.toEqual([])
  })

  it('go to the last one of a long list', async () => {
    objects = Object.fromEntries(Array.from({ length: 5 }, (_, index) => [`spaces/${team}/media/${index}.png`, 'image']))
    serveBucket({ pageSize: 2 })
    await spaces().close(team, EDI)
    await runAt(31)
    await runAt(42)
    expect(objects).toEqual({})
  })

  it('go from the disk without a bucket, and those of the spaces beside it stay', async () => {
    for (const name of ['NUXT_FROZEN_S3_BUCKET', 'NUXT_SPACES_S3_BUCKET'])
      vi.stubEnv(name, '')
    const [cwd, folder] = [process.cwd(), mkdtempSync(join(tmpdir(), 'space-purge-'))]
    const image = (space: number) => join(folder, '.media', 'spaces', String(space), 'media', 'a.png')
    for (const space of [team, personal]) {
      mkdirSync(join(image(space), '..'), { recursive: true })
      writeFileSync(image(space), 'image')
    }
    await spaces().close(team, EDI)
    await runAt(31)
    process.chdir(folder)
    try {
      await runAt(42)
      expect([team, personal].map(space => existsSync(image(space)))).toEqual([false, true])
    }
    finally {
      process.chdir(cwd)
      rmSync(folder, { recursive: true })
    }
  })

  it('go on the next run when the bucket keeps one, which holds the signal back', async () => {
    objects = { [`spaces/${team}/media/a.png`]: 'image' }
    serveBucket({ keepOnDelete: true })
    await spaces().close(team, EDI)
    await runAt(31)
    signal.mockClear()
    await expect(runAt(42)).rejects.toThrow('1 erasures failed')
    expect(signal).not.toHaveBeenCalled()
    expect(await spaceRow(team)).toMatchObject({ purgedAt: null })
    serveBucket()
    await runAt(43)
    expect(objects).toEqual({})
    expect(signal).toHaveBeenCalledOnce()
  })

  it('stay for a space that is not erased, for the first one, and without the bucket of the spaces', async () => {
    await expect(eraseSpaceMedia(team)).rejects.toThrow('not erased')
    await expect(eraseSpaceMedia(1)).rejects.toThrow('no folder of its own')
    await expect(eraseMedia(1, ['a.png'])).rejects.toThrow('no folder of its own')
    await spaces().close(team, EDI)
    await runAt(31)
    vi.stubEnv('NUXT_SPACES_S3_BUCKET', '')
    await expect(eraseSpaceMedia(team)).rejects.toThrow('NUXT_SPACES_S3_BUCKET')
    await expect(eraseMedia(team, ['a.png'])).rejects.toThrow('NUXT_SPACES_S3_BUCKET')
    expect(commands).toEqual([])
  })
})

describe('the unused images of an open space', () => {
  const [USED, LEFT, NEVER] = ['a', 'b', 'c'].map(digit => `${digit.repeat(32)}.png`) as [string, string, string]
  const key = (name: string, space = team) => `spaces/${space}/media/${name}`
  const stores = (space = team) => db.inSpace(space)
  const send = (name: string, space = team) => stores(space).mediaIndex.reserve(name, 10)
  const publish = (slug: string, ...names: string[]) => stores().content.writer.save({ slug, raw: `# Deck\n\n${names.map(name => `![](/media/${name})`).join('\n\n')}\n`, actor: 'unknown', accessFromText: true })
  const held = async (space = team) => (await db.rowsIn(space).select('spaceMedia')).map(row => row.mediaName).sort()

  beforeEach(async () => {
    for (const name of [USED, LEFT, NEVER]) {
      objects[key(name)] = 'image'
      await send(name)
    }
    objects[key(LEFT, personal)] = 'image'
    await send(LEFT, personal)
    await publish('kept', USED)
    await publish('deleted', USED, LEFT)
    await stores().deckMeta.purge('deleted')
  })

  it('go ten days after the deletion of the last deck, and those never cited eleven days after their upload', async () => {
    await runAt(1.5)
    await expect(stores().archive.usage()).resolves.toMatchObject({ imageBytes: 10, releasedBytes: 20 })
    await runAt(9)
    await expect(held()).resolves.toEqual([USED, LEFT, NEVER])
    await runAt(10.5)
    await expect(held()).resolves.toEqual([USED, NEVER])
    await runAt(12)
    await expect(held()).resolves.toEqual([USED])
    await expect(held(personal)).resolves.toEqual([])
    expect(Object.keys(objects)).toEqual([key(USED)])
    expect(vi.mocked(console.info).mock.calls.flat()).toContain(`[purge] unused images of the space ${team} erased (1, 0 MB)`)
  })

  it.each([
    ['a version', async () => void await db.rowsIn(team).insert('deckVersions', { deckSlug: 'kept', raw: `<!-- /media/${LEFT} -->`, publishedBy: 'edi', publishedAt: NOW })],
    ['a snapshot', () => stores().snapshots.add('kept', { raw: `![](/media/${LEFT}?v=2)`, authors: [] })],
    ['a draft', () => stores().drafts.create('kept', markdownToYDocUpdate(`![](/media/${LEFT})\n`))],
  ])('stay when %s holds one that the index lacks, and take their room again', async (_, write) => {
    await write()
    await expect(stores().archive.usage()).resolves.toMatchObject({ releasedBytes: 10 })
    await runAt(20)
    await expect(held()).resolves.toContain(LEFT)
    expect(objects).toHaveProperty([key(LEFT)])
    await expect(stores().mediaIndex.decksFor(LEFT)).resolves.toEqual(['kept'])
    await expect(stores().archive.usage()).resolves.toMatchObject({ imageBytes: 20 })
  })

  it('stay when a deck cites them again, and wait ten days after its own deletion', async () => {
    vi.setSystemTime(after(9))
    await publish('second', LEFT)
    await runAt(12)
    await expect(held()).resolves.toContain(LEFT)
    await stores().deckMeta.purge('second')
    await runAt(21)
    await expect(held()).resolves.toContain(LEFT)
    await runAt(23)
    await expect(held()).resolves.not.toContain(LEFT)
  })

  it('wait ten days after the last of two deletions between two runs', async () => {
    vi.setSystemTime(after(9))
    await publish('second', LEFT)
    await stores().deckMeta.purge('second')
    await runAt(12)
    await expect(held()).resolves.toContain(LEFT)
    await runAt(20)
    await expect(held()).resolves.not.toContain(LEFT)
  })

  it('go in one request, which is not sent again and does not wait forever', async () => {
    await runAt(10.5)
    const { calls, contexts } = vi.mocked(S3Client.prototype.send).mock as unknown as { calls: [object, { abortSignal?: AbortSignal }][], contexts: S3Client[] }
    expect(calls).toHaveLength(1)
    expect(calls[0]![1].abortSignal).toBeInstanceOf(AbortSignal)
    await expect(contexts[0]!.config.maxAttempts()).resolves.toBe(1)
  })

  it('keep the mark of a removal until it ends, though a deck cites them, and each removal ends its own', async () => {
    vi.setSystemTime(after(10.5))
    const first = (await purge().takeReleased(team, after(1)))!
    expect(first.images.map(image => image.name)).toEqual([LEFT])
    await publish('second', LEFT)
    await purge().releaseUnused(team, after(1))
    await expect(send(LEFT)).rejects.toThrow('deleting this image')
    vi.setSystemTime(after(11))
    const second = (await purge().takeReleased(team, after(11)))!
    expect(second.images.map(image => image.name)).toEqual([NEVER])
    await purge().imagesRemoved(team, second.takenAt)
    await expect(held()).resolves.toEqual([USED, LEFT])
  })

  it('stay for a day after a second upload', async () => {
    vi.setSystemTime(after(1.2))
    await send(NEVER)
    await runAt(1.5)
    await expect(stores().archive.usage()).resolves.toMatchObject({ imageBytes: 20, releasedBytes: 10 })
  })

  it('stay while the space is suspended or closed, and in the first space', async () => {
    await db.rowsIn(1).insert('spaceMedia', { mediaName: LEFT, bytes: 10, createdAt: NOW, releasedAt: NOW })
    await spaces().setSuspension(team, 'Hameçonnage')
    await accounts().close(EVE)
    await runAt(20)
    await expect(held()).resolves.toEqual([USED, LEFT, NEVER])
    await expect(held(personal)).resolves.toEqual([LEFT])
    await expect(held(1)).resolves.toEqual([LEFT])
    await expect(purge().takeReleased(team, after(20))).resolves.toBeNull()
    expect(commands).toEqual([])
  })

  it('keep their row when the bucket keeps their file, and take no upload for an hour', async () => {
    serveBucket({ keepOnDelete: true })
    await expect(runAt(10.5)).rejects.toThrow('erasures failed')
    await expect(held()).resolves.toContain(LEFT)
    await expect(send(LEFT)).rejects.toThrow('deleting this image')
    serveBucket()
    vi.setSystemTime(after(10.5).getTime() + 59 * 60 * 1000)
    await purgeSpaces()
    await expect(held()).resolves.toContain(LEFT)
    vi.setSystemTime(after(10.5).getTime() + 61 * 60 * 1000)
    await send(LEFT)
    await runAt(11)
    await expect(held()).resolves.toContain(LEFT)
  })

  it('go a thousand at a time', async () => {
    const names = Array.from({ length: 1001 }, (_, at) => `${at.toString(16).padStart(32, '0')}.png`)
    await db.rowsIn(team).insert('spaceMedia', names.map(mediaName => ({ mediaName, bytes: 1, createdAt: NOW, releasedAt: NOW })))
    await runAt(9)
    await expect(held()).resolves.toHaveLength(4)
    await runAt(9.5)
    await expect(held()).resolves.toHaveLength(3)
  })

  it('go from the disk without a bucket', async () => {
    const cwd = process.cwd()
    const folder = mkdtempSync(join(tmpdir(), 'vignettes-unused-'))
    process.chdir(folder)
    try {
      for (const name of ['NUXT_FROZEN_S3_BUCKET', 'NUXT_SPACES_S3_BUCKET'])
        vi.stubEnv(name, '')
      mkdirSync(join(folder, '.media', key('')), { recursive: true })
      const files = [USED, LEFT].map(name => join(folder, '.media', key(name)))
      files.forEach(file => writeFileSync(file, 'image'))
      await runAt(10.5)
      expect(files.map(file => existsSync(file))).toEqual([true, false])
    }
    finally {
      process.chdir(cwd)
      rmSync(folder, { recursive: true })
    }
  })
})

describe('a run', () => {
  it('erases nothing without the setting', async () => {
    vi.stubEnv('NUXT_SPACE_PURGE', '')
    await spaces().close(team, EDI)
    await runAt(31)
    await expect(erased(team)).resolves.toBe(false)
    expect(signal).not.toHaveBeenCalled()
  })

  it('erases nothing past its limit', async () => {
    vi.stubEnv('NUXT_SPACE_PURGE', '1')
    await spaces().close(team, EDI)
    await accounts().close(EVE)
    await expect(runAt(31)).rejects.toThrow('2 spaces and accounts are to erase, and NUXT_SPACE_PURGE admits 1')
    await expect(Promise.all([erased(team), exists(EVE)])).resolves.toEqual([false, true])
    expect(signal).not.toHaveBeenCalled()
  })

  it('goes on after a failure, and sends no signal', async () => {
    await spaces().close(team, EDI)
    await accounts().close(EVE)
    const failure = new Error('Failed query: update … params: eve-martin', { cause: new Error('connection lost') })
    vi.spyOn(purge(), 'eraseAccount').mockRejectedValueOnce(failure)
    await expect(runAt(31)).rejects.toThrow('1 erasures failed')
    // The number of the account, and never its name.
    expect(vi.mocked(console.error).mock.calls).toEqual([[`[purge] account ${EVE} stays:`, 'Error: connection lost']])
    await expect(Promise.all([erased(team), exists(EVE)])).resolves.toEqual([true, true])
    expect(signal).not.toHaveBeenCalled()
  })

  it('fails when the monitor refuses its signal', async () => {
    signal.mockResolvedValueOnce({ ok: false, status: 404 })
    await expect(runAt(1)).rejects.toThrow('refused the signal: 404')
  })
})
