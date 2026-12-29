import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import { PERSONAL_LIMITS, TEAM_LIMITS } from '#shared/spaces'
import { proposedSpaceName } from '#shared/spaces/creation'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { currentSpace, withSpace } from '../../layers/studio/server/utils/space'
import { ADAPTERS, freshSqlite, useAdapter } from './helpers/adapters'
import { anon, asUser, stubH3Globals } from './helpers/server-db'

// The creation of a space by an account, on PostgreSQL, the one database that
// takes a second space.
stubH3Globals()
const fixture = vi.hoisted(() => ({ inSpace: undefined as unknown as (space: number) => SpaceStores, instance: undefined as unknown as InstanceStores }))
vi.mock('../../layers/studio/server/utils/db', () => ({
  databaseReady: async () => {},
  servedSpace: () => 1,
  useStores: () => fixture.inSpace(currentSpace()),
  useInstanceStores: () => fixture.instance,
}))
let event: any
vi.stubGlobal('useEvent', () => event)
vi.stubGlobal('getRequestURL', (e: any) => new URL(`http://${e.headers.host}${e.path}`))
vi.stubGlobal('useRuntimeConfig', () => ({ app: {}, public: {}, session: {} }))
vi.stubGlobal('setResponseStatus', (e: any, status: number) => Object.assign(e, { answered: status }))

const SETTINGS = { NUXT_SESSION_PASSWORD: 'space-creation-password-with-32-chars', NUXT_STUDIO_URL: 'http://app.example', NUXT_PUBLIC_DECKS_URL: 'http://example', NUXT_SPACE_ADDRESSES: '1', NUXT_SPACE_SIGNUP: '1' }

const { default: readOpening } = await import('../../layers/studio/server/api/spaces/index.get')
const { default: createSpace } = await import('../../layers/studio/server/api/spaces/index.post')
const { default: setRole } = await import('../../layers/studio/server/api/admin/users/[id].patch')
const { default: space } = await import('../../layers/studio/server/middleware/00.space')
const { getAppSession } = await import('../../layers/studio/server/utils/actor')

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const [EVE, NOB] = [5, 6]
const spaces = () => db.instance.spaces
const open = (slug: string, kind: 'personal' | 'team' = 'team', account = EVE) => spaces().open({ slug, name: slug.toUpperCase(), kind, account })

beforeEach(async () => {
  for (const [name, value] of Object.entries(SETTINGS))
    vi.stubEnv(name, value)
  resetRateLimits()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  fixture.inSpace = db.inSpace
  fixture.instance = db.instance
  await spaces().rename(1, 'atelier')
  for (const [id, login] of [[EVE, 'eve'], [NOB, 'nob']] as const)
    await db.instance.accounts.upsertOnLogin({ id, login })
  await db.rows.update('users', { email: 'eve@example.org' }, { id: EVE })
})
afterAll(() => {
  vi.unstubAllEnvs()
})

describe('spaceStore.open', () => {
  it('gives the account a space of its kind, which it owns and which does not publish', async () => {
    const personal = await open('eve', 'personal')
    expect(personal).toMatchObject({ slug: 'eve', name: 'EVE', kind: 'personal', publishes: false, suspension: null, closing: null, ...PERSONAL_LIMITS })
    await expect(open('equipe')).resolves.toMatchObject({ kind: 'team', publishes: false, ...TEAM_LIMITS })
    await expect(db.inSpace(personal.id).members.list()).resolves.toMatchObject([{ id: EVE, role: 'owner' }])
    await expect(db.instance.accounts.spaces(EVE)).resolves.toMatchObject([{ slug: 'eve', kind: 'personal', role: 'owner' }, { slug: 'equipe', kind: 'team', role: 'owner' }])
    await expect(spaces().opening(EVE)).resolves.toEqual({ emailVerified: true, hasPersonal: true, personalClosingUntil: null, created: 2 })
    await expect(db.rows.select('spaces', { id: personal.id })).resolves.toMatchObject([{ createdBy: EVE, createdAt: expect.any(Date) }])
  })

  it('refuses an account without a verified address, a second personal space and a sixth space, and writes nothing', async () => {
    await expect(open('nob', 'team', NOB)).rejects.toMatchObject({ reason: 'email-unverified' })
    await open('eve', 'personal')
    await expect(open('autre', 'personal')).rejects.toMatchObject({ reason: 'personal-space-exists' })
    await expect(open('atelier')).rejects.toThrow(/belongs to another space/)
    await expect(open('login')).rejects.toThrow(/not a name a space takes/)
    await expect(spaces().opening(EVE)).resolves.toMatchObject({ created: 1 })
    for (const name of ['b', 'c', 'd', 'e'])
      await open(name)
    await expect(open('f')).rejects.toMatchObject({ reason: 'too-many-spaces' })
    expect((await spaces().list()).map(({ slug }) => slug)).toEqual(['atelier', 'eve', 'b', 'c', 'd', 'e'])
  })

  it('keeps one personal space per account in the database too', async () => {
    await open('eve', 'personal')
    await expect(db.rows.insert('spaces', { slug: 'autre', name: 'Autre', kind: 'personal', createdBy: EVE })).rejects.toThrow()
  })

  it('leaves the space without its account once the account is removed', async () => {
    const { id } = await open('equipe')
    await db.instance.accounts.remove(EVE)
    await expect(db.rows.select('spaces', { id })).resolves.toMatchObject([{ createdBy: null }])
  })

  it('has no second space to give on SQLite', async () => {
    const { createSqliteInstanceStores } = await import('../../layers/studio/server/db/sqlite/index')
    await expect(createSqliteInstanceStores(freshSqlite()).spaces.open({ slug: 'eve', name: 'Eve', kind: 'team', account: 1 })).rejects.toThrow(/holds a single space/)
  })
})

describe('the suspension of an account', () => {
  it('closes its personal space with its reason, leaves its team space open, and ends with it', async () => {
    const [personal, team] = [await open('eve', 'personal'), await open('equipe')]
    const states = async () => [(await spaces().state(personal.id)).suspension, (await spaces().bySlug('eve'))!.suspension, (await spaces().state(team.id)).suspension, (await db.instance.accounts.spaces(EVE)).map(({ suspended }) => suspended)]
    await db.instance.accounts.setSuspension(EVE, 'Contenu illicite')
    await expect(states()).resolves.toEqual(['Contenu illicite', 'Contenu illicite', null, [true, false]])
    await spaces().setSuspension(personal.id, 'Motif de l\'espace')
    expect((await states())[0]).toBe('Motif de l\'espace')
    await db.instance.accounts.setSuspension(EVE, null)
    await spaces().setSuspension(personal.id, null)
    await expect(states()).resolves.toEqual([null, null, null, [false, false]])
  })
})

const eve = (over: object) => asUser(EVE, 'eve', over)
const nob = (over: object) => asUser(NOB, 'nob', over)
type Visitor = (over: any) => any

async function ask(handler: any, visitor: Visitor, body?: unknown): Promise<any> {
  event = visitor({ method: body ? 'POST' : 'GET', path: '/api/spaces', headers: { host: 'app.example' }, body, context: { requestSpace: { id: 1, slug: null } } })
  return await withSpace(1, async () => handler(event)).catch(({ statusCode, data }: any) => ({ statusCode, reason: data?.reason }))
}
const create = (visitor: Visitor, over: object = {}) => ask(createSpace, visitor, { kind: 'team', slug: 'equipe', title: ' Équipe ', ...over })

describe('the routes of /api/spaces', () => {
  it('answer 404 without the setting, and 401 to a visitor', async () => {
    await expect(create(anon)).resolves.toMatchObject({ statusCode: 401 })
    await expect(ask(readOpening, anon)).resolves.toMatchObject({ statusCode: 401 })
    for (const setting of ['NUXT_SPACE_SIGNUP', 'NUXT_SPACE_ADDRESSES']) {
      vi.stubEnv(setting, '')
      for (const visitor of [anon, eve]) {
        await expect(create(visitor)).resolves.toMatchObject({ statusCode: 404 })
        await expect(ask(readOpening, visitor)).resolves.toMatchObject({ statusCode: 404 })
      }
      vi.stubEnv(setting, '1')
    }
    expect(await spaces().list()).toHaveLength(1)
  })

  it('create the space, and say what the account may still create', async () => {
    await expect(create(eve)).resolves.toEqual({ slug: 'equipe' })
    expect(event.answered).toBe(201)
    await expect(spaces().bySlug('equipe')).resolves.toMatchObject({ name: 'Équipe', kind: 'team' })
    await expect(ask(readOpening, eve)).resolves.toEqual({ emailVerified: true, hasPersonal: false, personalClosingUntil: null, created: 1 })
    await expect(ask(readOpening, nob)).resolves.toEqual({ emailVerified: false, hasPersonal: false, personalClosingUntil: null, created: 0 })
  })

  it('refuse a creation with its reason', async () => {
    await open('eve', 'personal')
    for (const [visitor, over, refusal] of [
      [eve, { title: ' ' }, { statusCode: 400, reason: undefined }],
      [eve, { kind: 'autre' }, { statusCode: 400, reason: undefined }],
      [eve, { slug: 'login' }, { statusCode: 400, reason: 'space-name-invalid' }],
      [eve, { slug: 'app' }, { statusCode: 400, reason: 'space-name-invalid' }],
      [eve, { slug: 'atelier' }, { statusCode: 409, reason: 'space-name-taken' }],
      [eve, { kind: 'personal' }, { statusCode: 409, reason: 'personal-space-exists' }],
      [nob, {}, { statusCode: 403, reason: 'email-unverified' }],
    ] as const)
      await expect(create(visitor, over), JSON.stringify(over)).resolves.toEqual(refusal)
    await db.rows.update('users', { spacesCreated: 5 }, { id: EVE })
    await expect(create(eve)).resolves.toEqual({ statusCode: 403, reason: 'too-many-spaces' })
  })

  it('stop an account that tries many names', async () => {
    for (let attempt = 0; attempt < 20; attempt++)
      await expect(create(eve, { slug: 'atelier' })).resolves.toMatchObject({ statusCode: 409 })
    await expect(create(eve)).resolves.toMatchObject({ statusCode: 429 })
  })
})

describe('a personal space', () => {
  it('gives no other account the role of owner or editor', async () => {
    const roleIn = async (id: number, role: string) => {
      await db.inSpace(id).members.setRole(NOB, 'viewer')
      event = eve({ method: 'PATCH', path: `/api/admin/users/${NOB}`, params: { id: String(NOB) }, headers: { host: 'app.example' }, body: { role }, context: { requestSpace: { id, slug: 'x' }, space: id } })
      return await withSpace(id, async () => (setRole as any)(event)).then(() => 'changed', ({ statusCode, data }: any) => [statusCode, data?.reason])
    }
    const [personal, team] = [await open('eve', 'personal'), await open('equipe')]
    for (const role of ['owner', 'editor'])
      await expect(roleIn(personal.id, role)).resolves.toEqual([400, 'role-not-in-personal-space'])
    await expect(roleIn(personal.id, 'viewer')).resolves.toBe('changed')
    await expect(roleIn(team.id, 'editor')).resolves.toBe('changed')
  })
})

describe('the session in a space that does not publish', () => {
  const sessionOf = async (visitor: Visitor) => {
    event = visitor({ method: 'GET', path: '/', headers: { host: 'app.example' }, context: { spaceSlug: 'eve' } })
    await space(event)
    return await withSpace(event.context.space, () => getAppSession(event))
  }

  it('gives its title and its kind to its members, and the name of its address to anyone else', async () => {
    const { id } = await open('eve', 'personal')
    await expect(sessionOf(eve)).resolves.toMatchObject({ opensSpaces: true, space: { id, slug: 'eve', name: 'EVE', kind: 'personal' } })
    for (const visitor of [anon, nob])
      expect((await sessionOf(visitor)).space).toEqual({ id, slug: 'eve', name: 'eve' })
    await spaces().setPublishes(id, true)
    expect((await sessionOf(anon)).space).toEqual({ id, slug: 'eve', name: 'EVE' })
    vi.stubEnv('NUXT_SPACE_SIGNUP', '')
    expect(await sessionOf(eve)).not.toHaveProperty('opensSpaces')
  })
})

describe('the name a title proposes', () => {
  it.each([
    ['Camille Roche', 'camille-roche'],
    ['Équipe « Œuvres & usages »', 'equipe-oeuvres-usages'],
    ['Login', ''],
    ['日本', ''],
    [`${'a'.repeat(62)} b`, 'a'.repeat(62)],
  ])('of %j is %j', (title, name) => {
    expect(proposedSpaceName(title)).toBe(name)
  })
})
