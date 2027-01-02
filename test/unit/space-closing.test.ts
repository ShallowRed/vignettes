import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErasedSpaceError, SpacesChangedError } from '../../layers/studio/server/db/ports'
import { closingEnd } from '../../layers/studio/shared/spaces'
import { ADAPTERS, freshSqlite, useAdapter } from './helpers/adapters'
import { anon, asUser, bearer, stubH3Globals } from './helpers/server-db'

// What a person does to their spaces and their account, through the stores and
// the routes, on PostgreSQL, the one database that takes a second space.
stubH3Globals()
const fixture = vi.hoisted(() => ({ inSpace: undefined as unknown as (space: number) => SpaceStores, instance: undefined as unknown as InstanceStores }))
const { currentSpace, spaceOfUpgrade } = await import('../../layers/studio/server/utils/space')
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
const SETTINGS = { NUXT_SESSION_PASSWORD: 'closing-password-with-32-characters', NUXT_STUDIO_URL: 'http://app.example', NUXT_PUBLIC_DECKS_URL: 'http://decks.example', NUXT_SPACE_ADDRESSES: '1', NUXT_SPACE_SIGNUP: '1' }

const { default: space } = await import('../../layers/studio/server/middleware/00.space')
const { default: origins } = await import('../../layers/studio/server/middleware/01.origins')
const { getActor, getAppSession } = await import('../../layers/studio/server/utils/actor')
const { mintToken } = await import('../../layers/studio/server/utils/personal-token')
const { resetRateLimits } = await import('../../layers/studio/server/utils/rate-limit')
const { default: logout } = await import('../../layers/studio/server/routes/auth/logout')
const { default: readToken } = await import('../../layers/studio/server/api/tokens/current.get')
const handlers = {
  '/api/account': (await import('../../layers/studio/server/api/account/index.get')).default,
  '/api/account/close': (await import('../../layers/studio/server/api/account/close.post')).default,
  '/api/account/reopen': (await import('../../layers/studio/server/api/account/reopen.post')).default,
  'rename': (await import('../../layers/studio/server/api/spaces/[id].patch')).default,
  'close': (await import('../../layers/studio/server/api/spaces/[id]/close.post')).default,
  'reopen': (await import('../../layers/studio/server/api/spaces/[id]/reopen.post')).default,
  'leave': (await import('../../layers/studio/server/api/spaces/[id]/leave.post')).default,
} as Record<string, any>

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const [EVE, EDI, ZOE, NOB] = [5, 6, 7, 8]
const LOGINS = { [EVE]: 'eve', [EDI]: 'edi', [ZOE]: 'zoe', [NOB]: 'nob' }
const DAY = 24 * 60 * 60 * 1000
const START = new Date('2026-12-29T10:00:00Z')
const after = (days: number) => new Date(START.getTime() + days * DAY)
const spaces = () => db.instance.spaces
const accounts = () => db.instance.accounts
const closing = async (id: number) => (await spaces().state(id)).closing

let personal: number
let team: number
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: START })
  for (const [name, value] of Object.entries(SETTINGS))
    vi.stubEnv(name, value)
  resetRateLimits()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  fixture.inSpace = db.inSpace
  fixture.instance = db.instance
  await spaces().rename(1, 'atelier')
  for (const [id, login] of Object.entries(LOGINS)) {
    await accounts().upsertOnLogin({ id: Number(id), login })
    await db.rows.update('users', { email: `${login}@example.org` }, { id: Number(id) })
  }
  personal = (await spaces().open({ slug: 'eve', name: 'Eve', kind: 'personal', account: EVE })).id
  team = (await spaces().open({ slug: 'equipe', name: 'Équipe', kind: 'team', account: EVE })).id
  await db.inSpace(team).members.setRole(EDI, 'editor')
})
afterEach(() => {
  vi.useRealTimers()
})
afterAll(() => {
  vi.unstubAllEnvs()
})

type Visitor = (over: any) => any
const as = (id: number): Visitor => over => asUser(id, LOGINS[id]!, over)
const [eve, edi, zoe, nob] = [as(EVE), as(EDI), as(ZOE), as(NOB)]

/** Calls a route of the instance as the studio does, from an address without a space. */
async function ask(visitor: Visitor, action: string, id?: number | string, body?: unknown): Promise<any> {
  const path = id === undefined ? action : action === 'rename' ? `/api/spaces/${id}` : `/api/spaces/${id}/${action}`
  event = visitor({ method: path === '/api/account' ? 'GET' : action === 'rename' ? 'PATCH' : 'POST', path, params: { id: String(id) }, body, headers: { host: 'app.example' }, context: {} })
  try {
    await space(event)
    return await handlers[action](event)
  }
  catch (error: any) {
    if (!error.statusCode)
      throw error
    return [error.statusCode, error.data?.reason, ...(error.data?.spaces ? [error.data.spaces.map((named: any) => named.slug)] : [])]
  }
}

/** Opens a page or a route of a space, up to the end of the first middleware. */
async function visit(visitor: Visitor, path = '/', { side = 'studio', ...address }: { named?: string, side?: string } = {}): Promise<any> {
  const named = 'named' in address ? address.named : 'equipe'
  event = visitor({ method: 'GET', path, headers: { host: side === 'studio' ? 'app.example' : `${named}.decks.example` }, context: side === 'studio' ? { spaceSlug: named } : {} })
  return await space(event).then(() => 'answered', ({ statusCode, data }: any) => ({ statusCode, data }))
}

describe('a closed space', () => {
  it('answers as a free name to others, tells its members until when it reopens, and comes back as it was', async () => {
    await expect(ask(eve, 'close', team)).resolves.toEqual({ closed: true })
    const until = after(30).toISOString()
    for (const path of ['/', '/api/presentations', '/slides/talk', '/__nuxt_error']) {
      for (const visitor of [anon, nob])
        await expect(visit(visitor, path)).resolves.toEqual(await visit(visitor, path, { named: 'personne' }))
      await expect(visit(eve, path, { side: 'decks' })).resolves.toEqual({ statusCode: 404, data: undefined })
    }
    await expect(visit(eve)).resolves.toEqual({ statusCode: 403, data: { reason: 'space-closing', until, owner: true } })
    await expect(visit(edi)).resolves.toEqual({ statusCode: 403, data: { reason: 'space-closing', until } })
    await expect(visit(edi, '/__nuxt_error')).resolves.toBe('answered')
    await expect(getAppSession(event)).resolves.toMatchObject({ loggedIn: true, spaces: [{ slug: 'equipe', closingUntil: until }] })
    await expect(spaceOfUpgrade({ url: 'http://app.example/collab?deck=talk&space=equipe' })).rejects.toMatchObject({ status: 404 })

    await expect(ask(eve, 'reopen', team)).resolves.toEqual({ reopened: true })
    await expect(visit(edi)).resolves.toBe('answered')
    await expect(db.inSpace(team).members.roleOf(EDI)).resolves.toBe('editor')
  })

  it('offers its reopening only to an owner who has opened it', async () => {
    await db.inSpace(team).members.invite({ userId: NOB, role: 'owner', invitedAs: 'nob', grantedBy: 'unknown' })
    await ask(eve, 'close', team)
    await expect(visit(nob)).resolves.toEqual({ statusCode: 403, data: { reason: 'space-closing', until: after(30).toISOString() } })
    await expect(ask(nob, 'reopen', team)).resolves.toEqual([404, undefined])
  })

  it('keeps its first date when it is closed again, and reopens after that date while it is there', async () => {
    await ask(eve, 'close', team)
    vi.setSystemTime(after(10))
    await ask(eve, 'close', team)
    await expect(closing(team)).resolves.toEqual(START)
    vi.setSystemTime(after(40))
    await expect(ask(eve, 'reopen', team)).resolves.toEqual({ reopened: true })
  })

  it('is closed and reopened by any of its owners, and by nobody else', async () => {
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await ask(eve, 'close', team)
    for (const action of ['close', 'reopen']) {
      await expect(ask(anon, action, team)).resolves.toEqual([401, undefined])
      await expect(ask(nob, action, team)).resolves.toEqual([404, undefined])
      await expect(ask(edi, action, team)).resolves.toEqual([403, undefined])
      for (const id of [404, 'mot', '1.5', ''])
        await expect(ask(eve, action, id)).resolves.toEqual([404, undefined])
    }
    await expect(ask(zoe, 'reopen', team)).resolves.toEqual({ reopened: true })
  })

  it('stays as it is for an owner who has not come yet', async () => {
    await db.inSpace(team).members.invite({ userId: ZOE, role: 'owner', invitedAs: 'zoe', grantedBy: 'unknown' })
    for (const action of ['close', 'leave'])
      await expect(ask(zoe, action, team)).resolves.toEqual([404, undefined])
    await expect(spaces().close(team, ZOE)).resolves.toBe(false)
  })

  it('is neither the first space nor a suspended one', async () => {
    await db.inSpace(1).members.setRole(EVE, 'owner')
    for (const action of ['close', 'reopen'])
      await expect(ask(eve, action, 1)).resolves.toEqual([403, 'first-space'])
    await spaces().setSuspension(team, 'Hameçonnage')
    for (const action of ['close', 'reopen'])
      await expect(ask(eve, action, team)).resolves.toEqual([403, 'space-suspended', ['equipe']])
    await expect(closing(team)).resolves.toBeNull()
  })

  it('is left out of the last space and of what a token works in', async () => {
    const home = async () => {
      event = eve({ method: 'GET', path: '/', headers: { host: 'app.example' }, context: {}, cookies: { last_space: String(team) } })
      await space(event)
      await origins(event)
      return event.redirectedTo
    }
    const { secret, tokenHash, prefix } = mintToken()
    await db.instance.tokens.create(EVE, { name: 'CLI', scope: 'write', tokenHash, prefix, expiresAt: after(60) }, START)
    const byToken = async (path: string) => {
      event = bearer(secret, { method: 'GET', path, headers: { host: 'app.example', authorization: `Bearer ${secret}` }, context: {} })
      await space(event)
      return await (readToken as any)(event)
    }
    await expect(home()).resolves.toBe('/equipe/')
    await ask(eve, 'close', team)
    await expect(home()).resolves.toBe('/eve/')
    await expect(byToken('/api/tokens/current')).resolves.toMatchObject({ spaces: [{ slug: 'eve' }] })
    await ask(eve, '/api/account/close')
    await expect(byToken('/api/tokens/current')).rejects.toMatchObject({ statusCode: 403, statusMessage: 'The account of this token is closed' })
  })
})

describe('renaming a space', () => {
  const rename = (visitor: Visitor, id: number, title: unknown = ' Équipe des lilas ') => ask(visitor, 'rename', id, { title })
  const named = async (id: number) => (await spaces().list()).find(space => space.id === id)

  it('changes the title alone, for an owner, in the first space and in a personal one too', async () => {
    await db.inSpace(1).members.setRole(EVE, 'owner')
    for (const id of [1, personal, team]) {
      const { slug } = (await named(id))!
      await expect(rename(eve, id)).resolves.toEqual({ renamed: true })
      await expect(named(id)).resolves.toMatchObject({ slug, name: 'Équipe des lilas' })
    }
  })

  it('is refused to anyone else, and for a closed or a suspended space', async () => {
    await expect(rename(anon, team)).resolves.toEqual([401, undefined])
    await expect(rename(nob, team)).resolves.toEqual([404, undefined])
    await expect(rename(edi, team)).resolves.toEqual([403, undefined])
    for (const title of ['', ' ', 'a'.repeat(81), 12])
      await expect(rename(eve, team, title)).resolves.toEqual([400, undefined])
    await spaces().close(team, EVE)
    await expect(rename(eve, team)).resolves.toEqual([409, undefined])
    await spaces().reopen(team, EVE)
    await spaces().setSuspension(team, 'Hameçonnage')
    await expect(rename(eve, team)).resolves.toEqual([403, 'space-suspended', ['equipe']])
    await expect(named(team)).resolves.toMatchObject({ name: 'Équipe' })
  })
})

describe('changing the address of a space', () => {
  const move = (visitor: Visitor, slug: unknown, id = team) => ask(visitor, 'rename', id, { title: 'Équipe', slug })
  const current = async () => (await spaces().list()).find(space => space.id === team)!.slug

  it('leads a page under the earlier address to the current one, and answers a route there', async () => {
    await expect(move(eve, 'lilas')).resolves.toEqual({ renamed: true })
    await visit(eve, '/')
    await origins(event)
    expect(event.redirectedTo).toBe('/lilas/')
    await expect(visit(edi, '/api/presentations')).resolves.toBe('answered')
    expect(event.context.requestSpace).toMatchObject({ id: team, slug: 'lilas', written: 'equipe' })
  })

  it('tells why it refuses a name, and keeps the address', async () => {
    await expect(move(edi, 'lilas')).resolves.toEqual([403, undefined])
    await expect(move(eve, 'login')).resolves.toEqual([400, 'space-name-invalid'])
    // The name of the studio, `app.example`, whose deck origin would be the studio.
    await expect(move(eve, 'app')).resolves.toEqual([400, 'space-name-invalid'])
    await expect(move(eve, 'atelier')).resolves.toEqual([409, 'space-name-taken'])
    await expect(move(eve, 12)).resolves.toEqual([400, undefined])
    await expect(current()).resolves.toBe('equipe')
    for (const slug of ['lilas', 'roses', 'iris'])
      await expect(move(eve, slug)).resolves.toEqual({ renamed: true })
    await expect(move(eve, 'pivoines')).resolves.toEqual([403, 'space-name-limit'])
    await expect(move(eve, 'iris')).resolves.toEqual({ renamed: true })
    const fixed = (await ask(eve, '/api/account')).spaces.map((joined: any) => [joined.id, joined.addressFixed])
    expect(fixed).toEqual([[personal, false], [team, true]])
  })

  it('counts each name tried, and not a change of the title', async () => {
    for (let attempt = 0; attempt < 20; attempt++)
      await move(eve, 'atelier')
    await expect(move(eve, 'lilas')).resolves.toEqual([429, undefined])
    await expect(move(eve, 'equipe')).resolves.toEqual({ renamed: true })
  })
})

describe('the room of a space, on the page of an account', () => {
  const roomsOf = async (visitor: Visitor) => (await ask(visitor, '/api/account')).spaces.map(({ id, room }: any) => [id, room.map(({ of, used, limit }: any) => [of, used, limit])])

  it('is for its owners and its editors, while it is open, and lists the limits it has', async () => {
    await db.inSpace(team).content.writer.save({ slug: 'bilan', raw: '# Été', actor: 'unknown', accessFromText: true })
    await db.inSpace(team).members.setRole(ZOE, 'viewer')
    const held = [['decks', 1, 300], ['texts', 7, 500 * 1024 ** 2], ['images', 0, 1024 ** 3]]
    await expect(roomsOf(edi)).resolves.toEqual([[team, held]])
    await expect(roomsOf(eve)).resolves.toEqual([[personal, [['decks', 0, 100], ['texts', 0, 100 * 1024 ** 2], ['images', 0, 200 * 1024 ** 2]]], [team, held]])
    await expect(roomsOf(zoe)).resolves.toEqual([[team, []]])
    await db.inSpace(team).members.invite({ userId: NOB, role: 'editor', invitedAs: 'nob', grantedBy: 'eve' })
    await expect(roomsOf(nob)).resolves.toEqual([[team, []]])
    await spaces().setSuspension(team, 'Hameçonnage')
    await expect(roomsOf(edi)).resolves.toEqual([[team, []]])
    await spaces().setSuspension(team, null)
    await spaces().setLimits(team, { deckLimit: null, mediaLimitBytes: null })
    await expect(roomsOf(edi)).resolves.toEqual([[team, [held[1]]]])
    await spaces().close(team, EVE)
    await expect(roomsOf(edi)).resolves.toEqual([[team, []]])
  })
})

describe('leaving a space', () => {
  it('takes out the member with its grants, from an open, a closed or a suspended space', async () => {
    for (const before of [() => {}, () => spaces().close(team, EVE), () => spaces().setSuspension(team, 'Hameçonnage')]) {
      await before()
      await db.inSpace(team).members.setRole(EDI, 'editor')
      await expect(ask(edi, 'leave', team)).resolves.toEqual({ left: true })
      await expect(db.inSpace(team).members.roleOf(EDI)).resolves.toBeNull()
      await expect(ask(edi, 'leave', team)).resolves.toEqual([404, undefined])
    }
  })

  it('keeps the only open owner, of a personal space too', async () => {
    await expect(ask(eve, 'leave', personal)).resolves.toEqual([409, 'last-owner'])
    await expect(ask(eve, 'leave', team)).resolves.toEqual([409, 'last-owner'])
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await accounts().close(ZOE)
    await expect(ask(eve, 'leave', team)).resolves.toEqual([409, 'last-owner'])
    await accounts().reopen(ZOE)
    await expect(ask(eve, 'leave', team)).resolves.toEqual({ left: true })
    await expect(ask(zoe, 'leave', team)).resolves.toEqual([409, 'last-owner'])
  })
})

describe('a closed account', () => {
  beforeEach(async () => {
    await db.inSpace(team).members.setRole(ZOE, 'owner')
  })

  it('is a visitor whose personal space is closed with it, and finds everything again', async () => {
    await expect(ask(eve, '/api/account/close')).resolves.toEqual({ closed: true })
    await expect(closing(personal)).resolves.toEqual(START)
    await expect(closing(team)).resolves.toBeNull()
    await expect(visit(eve)).resolves.toBe('answered')
    await expect(getActor(event)).resolves.toEqual({ role: 'anonymous', closing: { id: EVE, login: 'eve', since: START } })
    await expect(getAppSession(event)).resolves.toMatchObject({ user: null, loggedIn: false, role: 'anonymous', spaces: [], closingUntil: after(30).toISOString() })
    await expect(visit(eve, '/api/presentations', { named: 'eve' })).resolves.toMatchObject({ statusCode: 404 })
    await expect(ask(eve, '/api/account')).resolves.toMatchObject({ login: 'eve', spaces: [{ slug: 'eve', closingUntil: after(30).toISOString(), closedItself: false }, { slug: 'equipe', closingUntil: null }] })
    for (const action of ['close', 'reopen', 'leave'])
      await expect(ask(eve, action, personal)).resolves.toEqual([401, undefined])
    await expect(ask(eve, '/api/account/close')).resolves.toEqual([401, undefined])

    await expect(ask(eve, '/api/account/reopen')).resolves.toEqual({ reopened: true })
    await expect(ask(eve, '/api/account')).resolves.toMatchObject({ spaces: [{ closingUntil: null }, { closingUntil: null }] })
    await expect(visit(eve, '/', { named: 'eve' })).resolves.toBe('answered')
  })

  it('leads each page of the studio to its own, which is the one that reopens it', async () => {
    const other = (await spaces().open({ slug: 'club', name: 'Club', kind: 'team', account: NOB })).id
    await spaces().setSuspension(other, 'Hameçonnage')
    await accounts().close(EVE)
    for (const [path, named] of [['/', 'eve'], ['/', 'equipe'], ['/', 'club'], ['/account', 'equipe'], ['/', undefined], ['/login', undefined], ['/tokens', undefined], ['/spaces/new', undefined], ['/edit/talk', undefined]] as const) {
      await visit(eve, path, { named })
      expect(event.redirectedTo, `${named} ${path}`).toBe('/account')
    }
    for (const [visitor, path, options] of [[eve, '/account', {}], [eve, '/confidentialite', {}], [eve, '/slides/talk', {}], [eve, '/', { side: 'decks' }], [zoe, '/login', {}], [anon, '/login', {}]] as const) {
      await visit(visitor, path, { named: undefined, ...options })
      expect(event.redirectedTo, path).toBeUndefined()
    }
  })

  it('ends its sessions when it signs out', async () => {
    await accounts().close(EVE)
    await visit(eve)
    await logout(Object.assign(event, { method: 'POST' }))
    await visit(eve)
    await expect(getActor(event)).resolves.toEqual({ role: 'anonymous' })
  })

  it('is refused while a team would lose its only open owner, and named by it', async () => {
    const other = (await spaces().open({ slug: 'club', name: 'Club', kind: 'team', account: EVE })).id
    await expect(ask(eve, '/api/account/close')).resolves.toEqual([409, 'sole-owner', ['club']])
    await db.inSpace(other).members.invite({ userId: NOB, role: 'owner', invitedAs: 'nob', grantedBy: 'unknown' })
    await expect(ask(eve, '/api/account/close')).resolves.toEqual([409, 'sole-owner', ['club']])
    await accounts().setSuspension(ZOE, 'Hameçonnage')
    await expect(ask(eve, '/api/account/close')).resolves.toEqual([409, 'sole-owner', ['equipe', 'club']])
    await accounts().setSuspension(ZOE, null)
    // A closed team leaves the account free to close.
    await ask(eve, 'close', other)
    await expect(ask(eve, '/api/account/close')).resolves.toEqual({ closed: true })
  })

  it('closes whatever happens to a team that invited the person as its owner', async () => {
    await db.inSpace(team).members.invite({ userId: NOB, role: 'owner', invitedAs: 'nob', grantedBy: 'unknown' })
    await accounts().setSuspension(EVE, 'Hameçonnage')
    await accounts().setSuspension(ZOE, 'Hameçonnage')
    await spaces().setSuspension(team, 'Hameçonnage')
    await expect(ask(nob, '/api/account')).resolves.toMatchObject({ spaces: [{ role: 'owner', invited: true, soleOwner: false }] })
    await expect(ask(nob, '/api/account/close')).resolves.toEqual({ closed: true })
  })

  it('is refused while its personal space, or a team it alone owns, is suspended', async () => {
    await spaces().setSuspension(personal, 'Hameçonnage')
    await expect(ask(eve, '/api/account/close')).resolves.toEqual([403, 'space-suspended', ['eve']])
    await spaces().setSuspension(personal, null)
    await spaces().setSuspension(team, 'Hameçonnage')
    await db.inSpace(team).members.setRole(ZOE, 'viewer')
    await expect(ask(eve, '/api/account/close')).resolves.toEqual([403, 'space-suspended', ['equipe']])
    // Closed before its suspension, the team still holds the account.
    await db.rows.update('spaces', { closingAt: START }, { id: team })
    await expect(ask(eve, '/api/account/close')).resolves.toEqual([403, 'space-suspended', ['equipe']])
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await expect(ask(eve, '/api/account/close')).resolves.toEqual({ closed: true })
  })

  it('gives one date to an account and to a personal space closed before it, which stays closed after', async () => {
    await ask(eve, 'close', personal)
    vi.setSystemTime(after(10))
    await ask(eve, '/api/account/close')
    await expect(ask(eve, '/api/account')).resolves.toMatchObject({ spaces: [{ slug: 'eve', closedItself: true }, { slug: 'equipe', closedItself: false }] })
    await expect(closing(personal)).resolves.toEqual(after(10))
    await ask(eve, '/api/account/reopen')
    await expect(closing(personal)).resolves.toEqual(after(10))
    await expect(spaces().opening(EVE)).resolves.toMatchObject({ hasPersonal: true, personalClosingUntil: closingEnd(after(10)).toISOString() })
  })

  it('asks to try again when its spaces keep changing while it closes', async () => {
    vi.spyOn(accounts(), 'close').mockRejectedValueOnce(new SpacesChangedError())
    await expect(ask(eve, '/api/account/close')).resolves.toEqual([503, undefined])
  })

  it('is signed out, and its space unknown, when the instance erases them during a request', async () => {
    vi.spyOn(spaces(), 'close').mockRejectedValueOnce(new ErasedSpaceError(team))
    await expect(ask(eve, 'close', team)).resolves.toEqual([404, undefined])
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await ask(eve, '/api/account/close')
    vi.spyOn(accounts(), 'reopen').mockResolvedValueOnce(false)
    await expect(ask(eve, '/api/account/reopen')).resolves.toEqual([401, undefined])
  })

  it('creates no space', async () => {
    await accounts().close(EVE)
    await expect(spaces().open({ slug: 'club', name: 'Club', kind: 'team', account: EVE })).rejects.toThrow('No open account')
  })
})

describe('the end of a suspension', () => {
  it.each([
    ['of the account, with a personal space closed before', () => spaces().close(personal, EVE), () => accounts().setSuspension(EVE, 'Hameçonnage'), () => accounts().setSuspension(EVE, null)],
    ['of the personal space, with an account closed before', () => accounts().close(EVE), () => spaces().setSuspension(personal, 'Hameçonnage'), () => spaces().setSuspension(personal, null)],
  ])('%s, gives the thirty days again', async (_, close, suspend, open) => {
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await close()
    await suspend()
    vi.setSystemTime(after(29))
    await open()
    await expect(closing(personal)).resolves.toEqual(after(29))
    // Opening it again when it is open already moves nothing.
    vi.setSystemTime(after(35))
    await open()
    await expect(closing(personal)).resolves.toEqual(after(29))
  })

  it('of the account gives the thirty days again to the teams it closed', async () => {
    await spaces().close(team, EVE)
    await accounts().setSuspension(EVE, 'Hameçonnage')
    vi.setSystemTime(after(40))
    await accounts().setSuspension(EVE, null)
    await expect(closing(team)).resolves.toEqual(after(40))
    await expect(closing(personal)).resolves.toBeNull()
  })

  it('of a team gives the thirty days again to the team alone', async () => {
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await spaces().close(team, EVE)
    await accounts().close(EVE)
    await spaces().setSuspension(team, 'Hameçonnage')
    vi.setSystemTime(after(29))
    await spaces().setSuspension(team, null)
    await expect(closing(team)).resolves.toEqual(after(29))
    await expect(closing(personal)).resolves.toEqual(START)
  })
})

it('writes each change to the security log', async () => {
  vi.mocked(console.info).mockClear()
  await db.inSpace(team).members.setRole(ZOE, 'owner')
  await ask(eve, 'close', team)
  await ask(eve, 'reopen', team)
  await ask(eve, 'leave', team)
  await ask(eve, '/api/account/close')
  await ask(eve, '/api/account/reopen')
  const lines = vi.mocked(console.info).mock.calls.map(([line]) => String(line))
  expect(lines).toEqual(['space-closing', 'space-reopening', 'membership-end', 'account-closing', 'account-reopening'].map(action => expect.stringMatching(new RegExp(`^\\[security\\] ${action} .*by eve`))))
})

describe('the page of an account', () => {
  it('gives its identity, and tells of each space whether it is its only open owner', async () => {
    await expect(ask(eve, '/api/account')).resolves.toEqual({
      provider: 'github',
      login: 'eve',
      name: null,
      avatarUrl: null,
      email: 'eve@example.org',
      spaces: [
        { id: personal, slug: 'eve', name: 'Eve', kind: 'personal', role: 'owner', suspended: false, closingUntil: null, invited: false, soleOwner: true, closedItself: false, addressFixed: false, room: expect.any(Array) },
        { id: team, slug: 'equipe', name: 'Équipe', kind: 'team', role: 'owner', suspended: false, closingUntil: null, invited: false, soleOwner: true, closedItself: false, addressFixed: false, room: expect.any(Array) },
      ],
    })
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await expect(ask(eve, '/api/account')).resolves.toMatchObject({ spaces: [{ soleOwner: true }, { soleOwner: false }] })
    await expect(ask(edi, '/api/account')).resolves.toMatchObject({ spaces: [{ role: 'editor', soleOwner: false }] })
    await expect(ask(anon, '/api/account')).resolves.toEqual([401, undefined])
  })
})

describe('the settings of the instance', () => {
  it('close nothing more once it stops creating spaces, and still reopen', async () => {
    await db.inSpace(team).members.setRole(ZOE, 'owner')
    await ask(eve, 'close', team)
    vi.stubEnv('NUXT_SPACE_SIGNUP', '')
    for (const action of ['close', 'leave'])
      await expect(ask(eve, action, team)).resolves.toEqual([404, undefined])
    await expect(ask(eve, '/api/account/close')).resolves.toEqual([404, undefined])
    await expect(ask(eve, 'reopen', team)).resolves.toEqual({ reopened: true })
    await accounts().close(EVE)
    await expect(ask(eve, '/api/account')).resolves.toMatchObject({ login: 'eve' })
    await expect(ask(eve, '/api/account/reopen')).resolves.toEqual({ reopened: true })
  })

  it.each([
    ['without the space addresses', 'NUXT_SPACE_ADDRESSES', ''],
    ['on SQLite', 'NUXT_DATABASE_DRIVER', 'sqlite'],
  ])('answer 404 %s', async (_, name, value) => {
    vi.stubEnv(name, value)
    for (const action of ['close', 'reopen', 'leave'])
      await expect(ask(eve, action, team)).resolves.toEqual([404, undefined])
    for (const path of ['/api/account', '/api/account/close', '/api/account/reopen'])
      await expect(ask(eve, path)).resolves.toEqual([404, undefined])
  })

  it('close nothing on SQLite, which holds the first space alone', async () => {
    const { createSqliteInstanceStores } = await import('../../layers/studio/server/db/sqlite/index')
    const sqlite = createSqliteInstanceStores(freshSqlite())
    await expect(sqlite.spaces.close(1, EVE)).rejects.toThrow('The first space')
    await expect(sqlite.accounts.close(EVE)).rejects.toThrow('holds a single space')
  })
})
