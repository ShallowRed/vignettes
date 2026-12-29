import type { InstanceStores, SpaceStores } from '../../layers/studio/server/db/ports'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mintToken } from '../../layers/studio/server/utils/personal-token'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { currentSpace, spaceOfUpgrade } from '../../layers/studio/server/utils/space'
import { ADAPTERS, useAdapter } from './helpers/adapters'
import { anon, asUser, bearer, stubH3Globals } from './helpers/server-db'

// The requests of an instance with the space addresses, through its first
// middlewares, on PostgreSQL, the one database that takes a second space.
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
const config = () => ({ app: {}, public: {} as Record<string, unknown>, session: {} })
let pageConfig = config()
vi.stubGlobal('useRuntimeConfig', () => pageConfig)
vi.stubEnv('NUXT_SESSION_PASSWORD', 'suspension-password-with-32-characters')
vi.stubEnv('NUXT_STUDIO_URL', 'http://app.example')
vi.stubEnv('NUXT_PUBLIC_DECKS_URL', 'http://decks.example')
vi.stubEnv('NUXT_SPACE_ADDRESSES', '1')

const { default: space } = await import('../../layers/studio/server/middleware/00.space')
const { default: origins } = await import('../../layers/studio/server/middleware/01.origins')
const { getActor, getAppSession } = await import('../../layers/studio/server/utils/actor')

const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
const [EQUIPE, CLUB] = [2, 3]
const [OWNER, EDITOR, OUTSIDER] = [5, 6, 7]
const REASON = 'Une présentation imitait une page de connexion.'

async function createToken(account: number): Promise<string> {
  const { secret, tokenHash, prefix } = mintToken()
  await db.instance.tokens.create(account, { name: 'CLI', scope: 'write', tokenHash, prefix, expiresAt: new Date(Date.now() + 86_400_000) }, new Date())
  return secret
}

let secret: string
let outsiderSecret: string
beforeEach(async () => {
  resetRateLimits()
  fixture.inSpace = db.inSpace
  fixture.instance = db.instance
  await db.instance.spaces.rename(1, 'atelier')
  for (const [id, name] of [[EQUIPE, 'equipe'], [CLUB, 'club']] as const) {
    expect(await db.addSpace()).toBe(id)
    await db.instance.spaces.rename(id, name)
  }
  for (const [id, login] of [[OWNER, 'eve'], [EDITOR, 'edi'], [OUTSIDER, 'nob']] as const)
    await db.instance.accounts.upsertOnLogin({ id, login })
  await db.inSpace(EQUIPE).members.setRole(OWNER, 'owner')
  await db.inSpace(EQUIPE).members.setRole(EDITOR, 'editor')
  secret = await createToken(OWNER)
  outsiderSecret = await createToken(OUTSIDER)
  await db.instance.spaces.setSuspension(EQUIPE, REASON)
})
afterAll(() => {
  vi.unstubAllEnvs()
})

type Visitor = (over: Record<string, unknown>) => any
const eve: Visitor = over => asUser(OWNER, 'eve', over)
const edi: Visitor = over => asUser(EDITOR, 'edi', over)
const nob: Visitor = over => asUser(OUTSIDER, 'nob', over)
const byToken = (token: () => string): Visitor => over => bearer(token(), { ...over, headers: { ...over.headers as object, authorization: `Bearer ${token()}` } })
const eveByToken = byToken(() => secret)
const nobByToken = byToken(() => outsiderSecret)
const unknownToken = byToken(() => mintToken().secret)

/** Runs the first middleware on a request in a space, by its name on the studio or in the host of the decks. */
async function ask(visitor: Visitor, path: string, { named = 'equipe', side = 'studio', method = 'GET' } = {}): Promise<unknown> {
  pageConfig = config()
  event = visitor({ method, path, headers: { host: side === 'studio' ? 'app.example' : `${named}.decks.example` }, context: side === 'studio' ? { spaceSlug: named } : {} })
  return await space(event).then(() => 'answered', ({ statusCode, statusMessage, data }: any) => ({ statusCode, statusMessage, data }))
}

const NOT_FOUND = { statusCode: 404, statusMessage: 'Not found', data: undefined }
const refusal = (data: object = {}) => ({ statusCode: 403, statusMessage: 'This space is suspended', data: { reason: 'space-suspended', ...data } })

/** The path of each route of the server, with a word for each of its parameters. */
const ROUTES = fileURLToPath(new URL('../../layers/studio/server/', import.meta.url))
const paths = ['api', 'routes'].flatMap(dir => readdirSync(`${ROUTES}${dir}`, { recursive: true, encoding: 'utf8' })
  .filter(file => file.endsWith('.ts'))
  .map((file) => {
    const [, name, method = 'get'] = /^(.*?)(?:\.(get|post|put|patch|delete))?\.ts$/.exec(file)!
    return { path: `${dir === 'api' ? '/api' : ''}/${name!.replace(/\/index$/, '').replace(/\[[^\]]+\]/g, 'mot')}`, method: method.toUpperCase() }
  }))
const PAGES = ['/', '/trash', '/users', '/edit/talk', '/projects/divers', '/slides/talk', '/p/talk'].map(path => ({ path, method: 'GET' }))
/** The first segments of the routes that answer the members of a suspended space, whose answers hold nothing of it. */
const ANSWERED = /^\/(?:auth|themes|backgrounds|pictograms|api\/(?:auth\/(?:providers|session)|tokens|spaces|account|themes|pictograms|templates|recette))(?:\/|$)/

describe('a suspended space', () => {
  it('answers a person who is not a member, and any request to its decks, as a name no space has had', async () => {
    for (const { path, method } of [...paths, ...PAGES, { path: '/__nuxt_error', method: 'GET' }]) {
      resetRateLimits()
      for (const visitor of [anon, nob, nobByToken, unknownToken]) {
        const answer = await ask(visitor, path, { method })
        expect(answer, `${method} ${path}`).toEqual(NOT_FOUND)
        expect(await ask(visitor, path, { method, named: 'personne' })).toEqual(answer)
        // The error page reads the name of the space from this configuration.
        expect(pageConfig).toEqual(config())
      }
      await ask(anon, path, { method })
      expect(pageConfig).toEqual(config())
      for (const visitor of [anon, eve])
        expect(await ask(visitor, path, { method, side: 'decks' }), `${method} ${path} on the decks`).toEqual(NOT_FOUND)
    }
  })

  it('refuses each route and page of the space to its members, and gives the reason to its owner', async () => {
    for (const { path, method } of [...paths, ...PAGES]) {
      const answered = ANSWERED.test(path)
      expect(await ask(eve, path, { method }), `${method} ${path}`).toEqual(answered ? 'answered' : refusal({ explanation: REASON }))
      expect(await ask(edi, path, { method }), `${method} ${path}`).toEqual(answered ? 'answered' : refusal())
    }
    expect(await ask(eveByToken, '/api/presentations')).toEqual(refusal())
  })

  it('answers the error page to its members, with their other spaces', async () => {
    await db.inSpace(CLUB).members.setRole(OWNER, 'viewer')
    expect(await ask(eve, '/__nuxt_error')).toBe('answered')
    await expect(getAppSession(event)).resolves.toMatchObject({ role: 'owner', space: { slug: 'equipe' }, spaces: [{ slug: 'equipe', suspended: true }, { slug: 'club', suspended: false }] })
  })

  it('refuses the socket of the editor', async () => {
    await expect(spaceOfUpgrade({ url: 'http://app.example/collab?deck=talk&space=equipe' })).rejects.toMatchObject({ status: 404 })
    await expect(spaceOfUpgrade({ url: 'http://app.example/collab?deck=talk&space=club' })).resolves.toBe(CLUB)
  })

  it('is the last space of an account only without an open one', async () => {
    const home = async () => {
      event = eve({ method: 'GET', path: '/', headers: { host: 'app.example' }, context: {}, cookies: { last_space: String(EQUIPE) } })
      await space(event)
      await origins(event)
      return event.redirectedTo
    }
    await expect(home()).resolves.toBe('/equipe/')
    await db.inSpace(CLUB).members.setRole(OWNER, 'viewer')
    await expect(home()).resolves.toBe('/club/')
  })

  it('answers again once the operator opens it', async () => {
    await db.instance.spaces.setSuspension(EQUIPE, null)
    for (const visitor of [eve, edi, nob, anon])
      expect(await ask(visitor, '/')).toBe('answered')
  })
})

describe('a suspended account', () => {
  beforeEach(async () => {
    await db.instance.spaces.setSuspension(EQUIPE, null)
    await db.instance.accounts.setSuspension(OWNER, REASON)
  })

  it('is a visitor in every space, and its session gives the reason', async () => {
    expect(await ask(eve, '/')).toBe('answered')
    expect(event.context.actor ?? {}).not.toHaveProperty('id')
    await expect(getAppSession(event)).resolves.toMatchObject({ user: null, loggedIn: false, role: 'anonymous', spaces: [], suspension: REASON })
    expect(await ask(edi, '/')).toBe('answered')
    expect(await getAppSession(event)).not.toHaveProperty('suspension')
  })

  it('has its tokens refused', async () => {
    await ask(eveByToken, '/api/presentations')
    await expect(getActor(event)).rejects.toMatchObject({ statusCode: 403, statusMessage: 'The account of this token is suspended' })
  })

  it('finds its session again once the operator opens it', async () => {
    await db.instance.accounts.setSuspension(OWNER, null)
    await ask(eve, '/')
    await expect(getAppSession(event)).resolves.toMatchObject({ loggedIn: true, role: 'owner' })
  })
})
