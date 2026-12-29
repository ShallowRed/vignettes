import type { AppSession } from '#shared/access'
import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import { outsideSpaces } from '#shared/access'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { currentSpace } from '../../layers/studio/server/utils/space'
import { ADAPTERS, useAdapter } from './helpers/adapters'
import { anon, asUser, stubH3Globals } from './helpers/server-db'

// The requests of a studio with the space addresses, through its middlewares,
// on PostgreSQL, the one database that takes a second space.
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
vi.stubEnv('NUXT_SESSION_PASSWORD', 'last-space-password-with-32-characters')
vi.stubEnv('NUXT_STUDIO_URL', 'http://app.example')
vi.stubEnv('NUXT_PUBLIC_DECKS_URL', 'http://decks.example')

const { default: space } = await import('../../layers/studio/server/middleware/00.space')
const { default: origins } = await import('../../layers/studio/server/middleware/01.origins')
const { default: appSession } = await import('../../layers/studio/server/middleware/app-session')
const { getAppSession } = await import('../../layers/studio/server/utils/actor')

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const [ATELIER, EQUIPE, CLUB] = [1, 2, 3]

beforeEach(async () => {
  vi.stubEnv('NUXT_SPACE_ADDRESSES', '1')
  fixture.inSpace = db.inSpace
  fixture.instance = db.instance
  await db.instance.spaces.rename(ATELIER, 'atelier')
  for (const [id, name] of [[EQUIPE, 'equipe'], [CLUB, 'club']] as const) {
    expect(await db.addSpace()).toBe(id)
    await db.instance.spaces.rename(id, name)
  }
  for (const [id, login] of [[5, 'eve'], [6, 'nob']] as const)
    await db.instance.accounts.upsertOnLogin({ id, login })
  await db.inSpace(EQUIPE).members.setRole(5, 'viewer')
  await db.inSpace(CLUB).members.setRole(5, 'owner')
})
afterAll(() => {
  vi.unstubAllEnvs()
})

type Visitor = (over: Record<string, unknown>) => any
const eve: Visitor = over => asUser(5, 'eve', over)
const nob: Visitor = over => asUser(6, 'nob', over)

interface Outcome { redirect?: string, kept?: string, session: AppSession }

/** What the studio answers to a page or a route asked in a space, or without one. */
async function open(visitor: Visitor, path: string, { named, last, method = 'GET', headers = {} }: { named?: string, last?: number | string, method?: string, headers?: Record<string, string> } = {}): Promise<Outcome> {
  event = visitor({ method, path, headers: { host: 'app.example', ...headers }, context: { spaceSlug: named }, cookies: last === undefined ? {} : { last_space: String(last) } })
  await space(event)
  await origins(event)
  return { redirect: event.redirectedTo, kept: event.setCookies?.last_space, session: await getAppSession(event) }
}

/** The session the render of a page starts from, which its header reads. */
async function rendered(...request: Parameters<typeof open>): Promise<AppSession | undefined> {
  await open(...request)
  await appSession(event)
  return event.context.appSession
}

describe('the last space of an account', () => {
  it('is kept when a member opens a page of the studio in a space', async () => {
    await expect(open(eve, '/', { named: 'club' })).resolves.toMatchObject({ kept: String(CLUB) })
    await expect(open(eve, '/edit/talk', { named: 'equipe' })).resolves.toMatchObject({ kept: String(EQUIPE) })
  })

  it('is left as it is by any other request', async () => {
    for (const [visitor, path, options] of [
      [eve, '/', { named: 'atelier' }],
      [nob, '/', { named: 'club' }],
      [anon, '/', { named: 'club' }],
      [eve, '/api/projects', { named: 'club' }],
      [eve, '/slides/talk', { named: 'club' }],
      [eve, '/tokens', {}],
    ] as const)
      expect((await open(visitor, path, options)).kept, `${path} in ${'named' in options ? options.named : 'no space'}`).toBeUndefined()
  })
})

describe('an invitation', () => {
  const NAVIGATION = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }
  const invitedAs = async (id: number) => (await db.instance.accounts.spaces(id)).map(({ slug, invited }) => [slug, invited])
  beforeEach(async () => {
    for (const userId of [5, 6])
      await db.inSpace(ATELIER).members.invite({ userId, role: 'viewer', invitedAs: 'someone', grantedBy: 'unknown' })
  })

  it('waits for the person to open the space: their login leads to another one, or to the page without a space', async () => {
    expect((await open(eve, '/')).redirect).toBe('/equipe/')
    const { redirect, session } = await open(nob, '/', { last: ATELIER })
    expect(redirect).toBeUndefined()
    expect(outsideSpaces(session)).toBe(true)
    expect(session.spaces).toMatchObject([{ slug: 'atelier', invited: true }])
    expect((await open(nob, '/tokens')).session.space).toBeUndefined()
    await expect(invitedAs(6)).resolves.toEqual([['atelier', true]])
  })

  it.each([
    ['its catalog', '/', NAVIGATION],
    ['a deck', '/slides/talk', NAVIGATION],
    ['its catalog in a browser that sends no such header', '/', {}],
  ])('ends when the person opens %s', async (_, path, headers) => {
    await open(nob, path, { named: 'atelier', headers })
    await expect(invitedAs(6)).resolves.toEqual([['atelier', false]])
  })

  it.each([
    ['a frame', '/', { ...NAVIGATION, 'sec-fetch-dest': 'iframe' }],
    ['a request of a script', '/', { 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }],
    ['an API route', '/api/projects', NAVIGATION],
  ])('goes on after %s', async (_, path, headers) => {
    await open(nob, path, { named: 'atelier', headers })
    await expect(invitedAs(6)).resolves.toEqual([['atelier', true]])
  })
})

describe('the address of the studio', () => {
  it.each([
    ['the last space of a member', eve, CLUB, '/club/'],
    ['the space of the lowest id without a cookie', eve, undefined, '/equipe/'],
    ['the space of the lowest id when the member left the last one', eve, ATELIER, '/equipe/'],
    ['the space of the lowest id for a cookie that names no space', eve, 'x', '/equipe/'],
  ])('leads to %s', async (_, visitor, last, target) => {
    expect((await open(visitor, '/', { last })).redirect).toBe(target)
  })

  it('renders its page outside the spaces for a visitor and for an account without a space', async () => {
    for (const visitor of [anon, nob]) {
      const { redirect, session } = await open(visitor, '/', { last: CLUB })
      expect(redirect).toBeUndefined()
      expect(outsideSpaces(session)).toBe(true)
      expect(outsideSpaces((await open(visitor, '/', { named: 'club' })).session)).toBe(false)
    }
  })

  it('leads to the last space with the query of the address', async () => {
    expect((await open(eve, '/?q=a', { last: CLUB })).redirect).toBe('/club/?q=a')
  })

  it('leads any other page asked without a space to the first one', async () => {
    expect((await open(eve, '/trash', { last: CLUB })).redirect).toBe('/atelier/trash')
    expect((await open(eve, '/projects/divers/?q=a', { last: CLUB })).redirect).toBe('/atelier/projects/divers/?q=a')
  })
})

describe('the session a page shows', () => {
  const title = async (id: number) => (await db.instance.spaces.list()).find(entry => entry.id === id)!.name

  it('names the space of the address and lists the spaces of the account', async () => {
    const { session } = await open(eve, '/', { named: 'club', last: EQUIPE })
    expect(session).toMatchObject({ role: 'owner', space: { id: CLUB, slug: 'club', name: await title(CLUB) } })
    expect(session.spaces!.map(({ slug, role }) => [slug, role])).toEqual([['equipe', 'viewer'], ['club', 'owner']])
    await expect(open(anon, '/', { named: 'club' })).resolves.toMatchObject({ session: { role: 'anonymous', space: { slug: 'club' }, spaces: [] } })
  })

  it('says whether the space of the address publishes, to the roles that set the access of a deck', async () => {
    await expect(open(eve, '/', { named: 'club' })).resolves.toMatchObject({ session: { publishes: false } })
    await db.instance.spaces.setPublishes(CLUB, true)
    await expect(open(eve, '/', { named: 'club' })).resolves.toMatchObject({ session: { publishes: true } })
    for (const [visitor, path, options] of [[eve, '/', { named: 'equipe' }], [anon, '/', { named: 'club' }], [eve, '/tokens', { last: CLUB }]] as const)
      expect((await open(visitor, path, options)).session).not.toHaveProperty('publishes')
  })

  it('names the last space on a page of the instance, with the role held there', async () => {
    await expect(open(eve, '/tokens', { last: CLUB })).resolves.toMatchObject({ session: { role: 'owner', space: { id: CLUB, slug: 'club' } } })
    await expect(open(eve, '/tokens')).resolves.toMatchObject({ session: { role: 'viewer', space: { slug: 'equipe' } } })
    for (const visitor of [nob, anon])
      expect((await open(visitor, '/tokens', { last: CLUB })).session).toMatchObject({ role: 'anonymous', space: undefined, spaces: [] })
  })

  it('names the last space on the error page of an address without a space, and the space of the address on any other', async () => {
    const error = '/__nuxt_error?statusCode=404'
    await expect(rendered(eve, error, { last: CLUB })).resolves.toMatchObject({ role: 'owner', space: { id: CLUB, slug: 'club' } })
    await expect(rendered(eve, error, { named: 'equipe', last: CLUB })).resolves.toMatchObject({ role: 'viewer', space: { slug: 'equipe' } })
    for (const visitor of [nob, anon])
      await expect(rendered(visitor, error, { last: CLUB })).resolves.toMatchObject({ role: 'anonymous', space: undefined, spaces: [] })
  })

  it('keeps the last space when a page of the instance reads its session again', async () => {
    await expect(open(eve, '/api/auth/session', { last: CLUB })).resolves.toMatchObject({ session: { role: 'owner', space: { id: CLUB, slug: 'club' } } })
  })

  it('reads the role of the first space for another route asked without a space', async () => {
    const { session } = await open(eve, '/api/presentations', { last: CLUB })
    expect(session.role).toBe('anonymous')
    expect(session.space).toBeUndefined()
  })
})

describe('without the space addresses', () => {
  it('no page is redirected, no space is kept, and the session names none', async () => {
    vi.stubEnv('NUXT_SPACE_ADDRESSES', '')
    await db.inSpace(ATELIER).members.setRole(5, 'editor')
    for (const path of ['/', '/tokens', '/api/auth/session'])
      await expect(open(eve, path, { last: CLUB })).resolves.toEqual({ redirect: undefined, kept: undefined, session: { user: { id: 5, login: 'eve' }, loggedIn: true, role: 'editor', publishes: true } })
    expect(outsideSpaces((await open(anon, '/')).session)).toBe(false)
  })
})
