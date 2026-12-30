import process from 'node:process'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useInstanceStores } from '../../layers/studio/server/utils/db'
import { viewPassIdentity } from '../../layers/studio/server/utils/deck-pass'
import { deckOfPagePath, useDbContent, useDeckMeta, usePermissionStore } from '../../layers/studio/server/utils/sources'
import { nitroRoutes, pageRoutes, samplePath } from './helpers/nitro-routes'
import { anon, asUser, seedAccount, setupServerDb, stubH3Globals } from './helpers/server-db'

// The studio sends a deck page to the deck origin, with a ticket for a person
// the studio knows; the deck origin sends every other page back.
stubH3Globals()
setupServerDb()
vi.stubGlobal('getRequestURL', (e: any) => new URL(`http://${e.headers?.host ?? 'app.example'}${e.path ?? '/'}`))
vi.stubGlobal('useRuntimeConfig', () => ({ public: {}, session: { maxAge: 8 * 60 * 60, seal: { ttl: 2 * 60 * 60 * 1000 } } }))
process.env.NUXT_SESSION_PASSWORD = 'origins-routing-password-with-32-chars'

beforeAll(() => {
  process.env.NUXT_PUBLIC_DECKS_URL = 'http://decks.example'
  process.env.NUXT_STUDIO_URL = 'http://app.example'
})

const { default: origins } = await import('../../layers/studio/server/middleware/01.origins')
const { default: deckPass } = await import('../../layers/studio/server/routes/deck-pass.get')

const DECKS = { host: 'decks.example' }
const STUDIO = { host: 'app.example' }
/** The headers of a link the person follows in the studio. */
const CLICK = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'same-origin' }

beforeEach(async () => {
  await seedAccount(2, 'ana', 'viewer')
  await useDbContent().writer.save({ slug: 'secret', raw: '---\ntitle: Secret\n---\n\n# Secret', actor: 'unknown', accessFromText: true })
  await useDeckMeta().update('secret', { title: 'Secret', status: 'private', published: true })
  await usePermissionStore().set('secret', 2, 'viewer', 'boss')
})

afterAll(() => {
  delete process.env.NUXT_PUBLIC_DECKS_URL
  delete process.env.NUXT_STUDIO_URL
})

describe('the addresses of the spaces', () => {
  // The space each request reaches, as `00.space.ts` gives it: the first space
  // without a name, the second space under its current name or an earlier one.
  const FIRST = { id: 1, slug: null, written: null }
  const CURRENT = { id: 2, slug: 'atelier', written: 'atelier' }
  const EARLIER = { id: 2, slug: 'atelier', written: 'ancien' }
  async function redirect(host: string, path: string, requestSpace: object, method = 'GET') {
    const event = anon({ context: { requestSpace }, method, path, headers: { host } })
    await origins(event)
    return event.redirectedTo
  }

  beforeAll(() => {
    process.env.NUXT_SPACE_ADDRESSES = '1'
  })
  // Each test opens a database of its own.
  beforeEach(() => useInstanceStores().spaces.rename(1, 'lucaspoulain'))
  afterAll(() => {
    delete process.env.NUXT_SPACE_ADDRESSES
  })

  it('sends a page of a space to the address of its space on the studio', async () => {
    await expect(redirect('app.example', '/edit/secret?slide=2', FIRST)).resolves.toBe('/lucaspoulain/edit/secret?slide=2')
    await expect(redirect('app.example', '/trash', FIRST)).resolves.toBe('/lucaspoulain/trash')
    await expect(redirect('app.example', '/projects/divers', EARLIER)).resolves.toBe('/atelier/projects/divers')
    await expect(redirect('app.example', '/edit/secret', CURRENT)).resolves.toBeUndefined()
  })

  it('answers the other routes where they are asked, a write included', async () => {
    for (const [path, method] of [['/api/projects', 'GET'], ['/api/presentations/secret', 'PUT'], ['/media/a.png', 'GET']] as const) {
      await expect(redirect('app.example', path, FIRST, method), path).resolves.toBeUndefined()
      await expect(redirect('app.example', path, EARLIER, method), path).resolves.toBeUndefined()
    }
  })

  it('sends a page of the instance asked under a space to its address without one', async () => {
    await expect(redirect('app.example', '/login?redirect=%2Fatelier%2Fslides%2Fsecret', CURRENT)).resolves.toBe('/login?redirect=%2Fatelier%2Fslides%2Fsecret')
    await expect(redirect('app.example', '/tokens', FIRST)).resolves.toBeUndefined()
  })

  it('sends a deck page of the studio to the subdomain of its space', async () => {
    await expect(redirect('app.example', '/slides/secret', CURRENT)).resolves.toBe('http://atelier.decks.example/slides/secret')
    await expect(redirect('app.example', '/slides/secret', EARLIER)).resolves.toBe('http://atelier.decks.example/slides/secret')
    await expect(redirect('app.example', '/p/talk', FIRST)).resolves.toBe('http://lucaspoulain.decks.example/p/talk')
  })

  it('sends a page of the studio asked on a deck origin to the studio, in the space of the host', async () => {
    await expect(redirect('atelier.decks.example', '/edit/secret', CURRENT)).resolves.toBe('http://app.example/atelier/edit/secret')
    await expect(redirect('atelier.decks.example', '/login?redirect=x', CURRENT)).resolves.toBe('http://app.example/login?redirect=x')
    await expect(redirect('decks.example', '/', FIRST)).resolves.toBe('http://app.example/')
    await expect(redirect('atelier.decks.example', '/api/projects', CURRENT, 'POST')).rejects.toMatchObject({ statusCode: 404 })
  })

  it('sends a deck page to the subdomain of the current name of its space, and answers the other deck routes', async () => {
    await expect(redirect('decks.example', '/slides/secret', FIRST)).resolves.toBe('http://lucaspoulain.decks.example/slides/secret')
    await expect(redirect('ancien.decks.example', '/slides/secret#/2', EARLIER)).resolves.toBe('http://atelier.decks.example/slides/secret#/2')
    await expect(redirect('atelier.decks.example', '/slides/secret', CURRENT)).resolves.toBeUndefined()
    for (const path of ['/api/presentations/secret', '/_og/d/x.png', '/deck-pass?ticket=t']) {
      await expect(redirect('decks.example', path, FIRST), path).resolves.toBeUndefined()
      await expect(redirect('ancien.decks.example', path, EARLIER), path).resolves.toBeUndefined()
    }
  })

  it('answers every address of the first space as before, or sends it to the same route in the first space', async () => {
    const FIRST_NAMED = { id: 1, slug: 'lucaspoulain', written: 'lucaspoulain' }
    // An answer as an address on the origin the request was made to, or 404.
    async function outcome(host: string, method: string, path: string, requestSpace: object) {
      const event = anon({ context: { requestSpace }, method, path, headers: { host } })
      try {
        await origins(event)
      }
      catch (error) {
        return `${(error as { statusCode: number }).statusCode}`
      }
      return new URL(event.redirectedTo ?? path, `http://${host}`).href
    }
    // The same address without the name of the first space.
    const unnamed = (address: string) => address
      .replace('//lucaspoulain.decks.example', '//decks.example')
      .replace(/^(http:\/\/[^/]+)\/lucaspoulain(?=[/?#]|$)/, (_, origin) => `${origin}`)
      .replace(/^(http:\/\/[^/]+)(?=[?#]|$)/, '$1/')
    const routes = [...nitroRoutes(), ...pageRoutes()].map(route => route.split(' ') as [string, string])
    const changed: string[] = []
    for (const [method, pattern] of routes) {
      const path = samplePath(pattern)
      for (const [host, before, requestSpace] of [['app.example', 'app.example', FIRST], ['decks.example', 'decks.example', FIRST], ['lucaspoulain.decks.example', 'decks.example', FIRST_NAMED]] as const) {
        delete process.env.NUXT_SPACE_ADDRESSES
        const earlier = await outcome(before, method, path, FIRST)
        process.env.NUXT_SPACE_ADDRESSES = '1'
        const now = unnamed(await outcome(host, method, path, requestSpace))
        if (now !== earlier)
          changed.push(`${method} ${pattern} on ${host}: ${earlier} → ${now}`)
      }
    }
    expect(changed).toEqual([])
  })

  it('sends a read on another host to the studio, in the space of the address, refuses a write there, and leaves a health check where it asks', async () => {
    await expect(redirect('other.example', '/edit/secret', CURRENT)).resolves.toBe('http://app.example/atelier/edit/secret')
    await expect(redirect('127.0.0.1:3000', '/', FIRST)).resolves.toBeUndefined()
    await expect(redirect('other.example', '/api/presentations/secret', CURRENT, 'PUT')).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('the deck origin', () => {
  it('sends a page of the studio to the studio, and lets the deck routes through', async () => {
    const page = anon({ context: {}, method: 'GET', path: '/edit/secret?slide=2', headers: DECKS })
    await origins(page)
    expect(page.redirectedTo).toBe('http://app.example/edit/secret?slide=2')
    expect(page.context.originSide).toBe('decks')
    for (const path of ['/slides/secret', '/api/presentations/secret', '/_og/d/slides/secret', '/deck-pass?ticket=t']) {
      const event = anon({ context: {}, method: 'GET', path, headers: DECKS })
      await origins(event)
      expect(event.redirectedTo, path).toBeUndefined()
    }
    const upper = anon({ context: {}, method: 'GET', path: '/Slides/secret', headers: DECKS })
    await origins(upper)
    expect(upper.redirectedTo).toBe('http://app.example/Slides/secret')
  })

  it('refuses every write of the studio (404), and lets unlock and comment writes through', async () => {
    const allowedWrites = new Set([
      'POST /api/p/:alias/unlock',
      'POST /api/presentations/:slug/unlock',
      'POST /api/presentations/:slug/comments',
      'PATCH /api/presentations/:slug/comments/:id',
      'POST /api/presentations/:slug/comments/:id/replies',
      'PATCH /api/presentations/:slug/comments/:id/replies/:messageId',
      'DELETE /api/presentations/:slug/comments/:id/replies/:messageId',
    ])
    const writes = nitroRoutes().filter(route => !/^(?:GET|HEAD) /.test(route))
    expect(writes.length).toBeGreaterThan(30)
    for (const route of writes) {
      const [method, pattern] = route.split(' ') as [string, string]
      const answer = origins(anon({ context: {}, method, path: samplePath(pattern), headers: DECKS }))
      if (allowedWrites.has(route))
        await expect(answer, route).resolves.toBeUndefined()
      else
        await expect(answer, route).rejects.toMatchObject({ statusCode: 404 })
    }
  })
})

describe('another address of the instance', () => {
  it('sends a read to the studio, refuses a write, and lets the loopback address through', async () => {
    const platform = anon({ context: {}, method: 'GET', path: '/edit/secret?slide=2', headers: { host: 'app.platform.example' } })
    await origins(platform)
    expect(platform.redirectedTo).toBe('http://app.example/edit/secret?slide=2')
    expect(platform.redirectCode).toBe(302)
    const write = anon({ context: {}, method: 'POST', path: '/api/presentations/secret/markdown', headers: { host: 'app.platform.example' } })
    await expect(origins(write)).rejects.toMatchObject({ statusCode: 404 })
    for (const host of ['127.0.0.1:3000', 'localhost:3000']) {
      const health = anon({ context: {}, method: 'GET', path: '/', headers: { host } })
      await origins(health)
      expect(health.redirectedTo, host).toBeUndefined()
    }
  })
})

describe('the page of the editor', () => {
  it('answers on the deck origin alone, which learns the origin of the studio', async () => {
    const framed = anon({ context: {}, method: 'GET', path: '/editor-frame', headers: DECKS })
    await origins(framed)
    expect(framed.redirectedTo).toBeUndefined()
    expect(framed.context.studioOrigin).toBe('http://app.example')
    for (const path of ['/editor-frame', '/editor-frame/?a'])
      await expect(origins(asUser(2, 'ana', { context: {}, method: 'GET', path, headers: { ...STUDIO, ...CLICK } })), path).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('a deck page of the studio', () => {
  it('goes to the deck origin, with a ticket for a person who may read the deck', async () => {
    const anonymous = anon({ context: {}, method: 'GET', path: '/slides/secret?draft', headers: STUDIO })
    await origins(anonymous)
    expect(anonymous.redirectedTo).toBe('http://decks.example/slides/secret?draft')

    const click = asUser(2, 'ana', { context: {}, method: 'GET', path: '/slides/secret', headers: { ...STUDIO, ...CLICK } })
    await origins(click)
    const target = new URL(click.redirectedTo)
    expect(`${target.origin}${target.pathname}`).toBe('http://decks.example/deck-pass')
    expect(target.searchParams.get('to')).toBe('/slides/secret')

    const redeem = anon({ headers: DECKS, query: Object.fromEntries(target.searchParams) })
    await deckPass(redeem)
    expect(redeem.redirectedTo).toBe('/slides/secret')
    expect(redeem.responseHeaders).toMatchObject({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    await expect(viewPassIdentity(anon({ cookies: redeem.setCookies }), 'secret')).resolves.toMatchObject({ login: 'ana' })
  })

  it('gives a ticket for an address typed in the address bar', async () => {
    const typed = asUser(2, 'ana', { context: {}, method: 'GET', path: '/p/secret-2026', headers: { ...STUDIO, ...CLICK, 'sec-fetch-site': 'none' } })
    await useDeckMeta().update('secret', { alias: 'secret-2026' })
    await origins(typed)
    expect(new URL(typed.redirectedTo).pathname).toBe('/deck-pass')
  })

  it.each([
    ['a page of the same site', { 'sec-fetch-site': 'same-site' }],
    ['a page of another site', { 'sec-fetch-site': 'cross-site' }],
    ['a frame', { 'sec-fetch-dest': 'iframe' }],
    ['a fetch', { 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty' }],
  ])('gives no ticket to a request that %s makes', async (_from, headers) => {
    const event = asUser(2, 'ana', { context: {}, method: 'GET', path: '/slides/secret', headers: { ...STUDIO, ...CLICK, ...headers } })
    await origins(event)
    expect(event.redirectedTo).toBe('http://decks.example/slides/secret')
  })

  it('refuses a script that sends an unknown personal token', async () => {
    const event = anon({ context: {}, method: 'GET', path: '/slides/secret', headers: { ...STUDIO, authorization: 'Bearer vgt_unknown' } })
    await expect(origins(event)).rejects.toMatchObject({ statusCode: 401 })
  })

  it('gives no ticket for a deck the person may not read', async () => {
    await usePermissionStore().remove('secret', 2)
    const event = asUser(2, 'ana', { context: {}, method: 'GET', path: '/slides/secret', headers: { ...STUDIO, ...CLICK } })
    await origins(event)
    expect(event.redirectedTo).toBe('http://decks.example/slides/secret')
  })

  it('gives a pass that ends with the session', async () => {
    const sessionCreatedAt = Date.now() - 8 * 60 * 60 * 1000 + 10 * 1000
    const click = asUser(2, 'ana', { context: {}, method: 'GET', path: '/slides/secret', headers: { ...STUDIO, ...CLICK }, sessionCreatedAt })
    await origins(click)
    const redeem = anon({ headers: DECKS, query: Object.fromEntries(new URL(click.redirectedTo).searchParams) })
    await deckPass(redeem)
    await expect(viewPassIdentity(anon({ cookies: redeem.setCookies }), 'secret')).resolves.toMatchObject({ login: 'ana' })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 1000 })
    try {
      await expect(viewPassIdentity(anon({ cookies: redeem.setCookies }), 'secret')).resolves.toBeNull()
    }
    finally {
      vi.useRealTimers()
    }
  })
})

describe('an address with encoded characters', () => {
  // h3 decodes `event.path` up to its query, and `Location` refuses a character
  // outside Latin-1 and a line break.
  const event = (over: Record<string, any>, url: string) => ({ ...over, method: 'GET', path: url.replace(/^[^?]*/, decodeURIComponent), node: { req: { url } } }) as any

  it.each(['/a%E2%80%99b', '/a%0Ab', '/a%3Fb?slide=2', '/a%23b'])('keeps them when %s goes to the studio', async (url) => {
    const page = event(anon({ context: {}, headers: DECKS }), url)
    await origins(page)
    expect(page.redirectedTo).toBe(`http://app.example${url}`)
    const other = event(anon({ context: {}, headers: { host: 'app.platform.example' } }), url)
    await origins(other)
    expect(other.redirectedTo).toBe(`http://app.example${url}`)
  })

  it('keeps them when a deck page goes to the deck origin, through a ticket or without one', async () => {
    const anonymous = event(anon({ context: {}, headers: STUDIO }), '/p/l%E2%80%99essai')
    await origins(anonymous)
    expect(anonymous.redirectedTo).toBe('http://decks.example/p/l%E2%80%99essai')
    const click = event(asUser(2, 'ana', { context: {}, headers: { ...STUDIO, ...CLICK } }), '/slides/%73ecret')
    await origins(click)
    expect(new URL(click.redirectedTo).searchParams.get('to')).toBe('/slides/%73ecret')
    const redeem = anon({ headers: DECKS, query: Object.fromEntries(new URL(click.redirectedTo).searchParams) })
    await deckPass(redeem)
    expect(redeem.redirectedTo).toBe('/slides/%73ecret')
    await expect(viewPassIdentity(anon({ cookies: redeem.setCookies }), 'secret')).resolves.toMatchObject({ login: 'ana' })
  })

  it('keeps them when the address takes the name of its space', async () => {
    process.env.NUXT_SPACE_ADDRESSES = '1'
    try {
      const earlier = { id: 2, slug: 'atelier', written: 'ancien' }
      const unnamed = { id: 1, slug: null, written: null }
      for (const [host, url, target, requestSpace = earlier] of [
        ['app.example', '/projects/l%E2%80%99essai', '/atelier/projects/l%E2%80%99essai'],
        ['app.example', '/p/l%E2%80%99essai', 'http://atelier.decks.example/p/l%E2%80%99essai'],
        ['ancien.decks.example', '/p/l%E2%80%99essai', 'http://atelier.decks.example/p/l%E2%80%99essai'],
        ['ancien.decks.example', '/projects/l%E2%80%99essai', 'http://app.example/atelier/projects/l%E2%80%99essai'],
        ['other.example', '/projects/l%E2%80%99essai', 'http://app.example/ancien/projects/l%E2%80%99essai'],
        ['other.example', '/l%E2%80%99essai', 'http://app.example/l%E2%80%99essai', unnamed],
      ] as const) {
        const page = event(anon({ context: { requestSpace }, headers: { host } }), url)
        await origins(page)
        expect(page.redirectedTo, `${url} on ${host}`).toBe(target)
      }
    }
    finally {
      delete process.env.NUXT_SPACE_ADDRESSES
    }
  })
})

describe('/deck-pass', () => {
  it('answers on the deck origin alone', async () => {
    const click = asUser(2, 'ana', { context: {}, method: 'GET', path: '/slides/secret', headers: { ...STUDIO, ...CLICK } })
    await origins(click)
    const ticket = new URL(click.redirectedTo).searchParams.get('ticket')
    await expect(deckPass(anon({ headers: STUDIO, query: { ticket, to: '/slides/secret' } }))).rejects.toMatchObject({ statusCode: 404 })
  })

  it.each(['//evil.example/slides/secret', '/\\evil.example', 'https://evil.example/slides/secret'])('opens no other site for %s', async (to) => {
    const event = anon({ headers: DECKS, query: { ticket: 'x', to } })
    await deckPass(event)
    expect(event.redirectedTo).toBe('/')
  })
})

describe('deckOfPagePath', () => {
  it('names the deck of each kind of page', async () => {
    await useDeckMeta().update('secret', { alias: 'secret-2026', frozenBundle: 'secret-bundle' })
    expect(await deckOfPagePath('/slides/secret')).toBe('secret')
    expect(await deckOfPagePath('/slides/secret-2026/')).toBe('secret')
    expect(await deckOfPagePath('/slides/%73ecret')).toBe('secret')
    expect(await deckOfPagePath('/unlock/secret?return=/slides/secret')).toBe('secret')
    expect(await deckOfPagePath('/p/secret-2026')).toBe('secret')
    expect(await deckOfPagePath('/p/none')).toBeNull()
    expect(await deckOfPagePath('/frozen/secret-bundle/slides/secret--standalone/')).toBe('secret')
    expect(await deckOfPagePath('/slides/%E0%A4%A')).toBeNull()
    expect(await deckOfPagePath('/edit/secret')).toBeNull()
  })
})

describe('an instance with one origin', () => {
  it('sends nothing anywhere', async () => {
    const decks = process.env.NUXT_PUBLIC_DECKS_URL
    delete process.env.NUXT_PUBLIC_DECKS_URL
    try {
      const event = anon({ context: {}, method: 'GET', path: '/slides/secret', headers: STUDIO })
      await origins(event)
      expect(event.redirectedTo).toBeUndefined()
      expect(event.context.originSide).toBe('single')
    }
    finally {
      process.env.NUXT_PUBLIC_DECKS_URL = decks
    }
  })
})
