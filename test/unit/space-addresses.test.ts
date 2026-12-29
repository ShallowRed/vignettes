import type { AddressInfo } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deckOriginOf, RESERVED_SPACE_NAMES, spaceOfHost, spacePath, splitSpacePath } from '#shared/origins/space-address'
import { createApp, createError, defineEventHandler, getCookie, getRequestHeader, getRequestURL, toNodeListener } from 'h3'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { closeDatabase, databaseReady, useInstanceStores } from '../../layers/studio/server/utils/db'
import { requestSide, sideOfOrigin } from '../../layers/studio/server/utils/deck-origin'
import { spaceOfRequest, spaceOfUpgrade } from '../../layers/studio/server/utils/space'
import { PGLITE_TIMEOUT } from './helpers/adapters'
import { useMigratedTestDb } from './helpers/server-db'

describe('the address of a space', () => {
  it('holds the name in the first segment of the studio', () => {
    expect(spacePath('atelier', '/edit/talk?draft')).toBe('/atelier/edit/talk?draft')
    expect(splitSpacePath('/atelier/edit/talk?draft')).toEqual({ space: 'atelier', path: '/edit/talk?draft' })
    expect(splitSpacePath('/atelier')).toEqual({ space: 'atelier', path: '/' })
    expect(splitSpacePath('/atelier?tri=nom')).toEqual({ space: 'atelier', path: '/?tri=nom' })
  })

  it.each([...[...RESERVED_SPACE_NAMES].map(name => `/${name}/x`), '/', '/_nuxt/entry.js', '/favicon.svg', '/Atelier/x', '/%61telier/x', '//atelier/x', '/xn--atelier/x'])('takes no name out of %s', (path) => {
    expect(splitSpacePath(path)).toEqual({ space: null, path })
  })

  it('holds the name in a subdomain of the deck origin', () => {
    expect(deckOriginOf('atelier', 'http://decks.example:3000')).toBe('http://atelier.decks.example:3000')
    expect(spaceOfHost('atelier.decks.example:3000', 'decks.example:3000')).toBe('atelier')
    for (const host of ['decks.example', 'a.b.decks.example', '.decks.example', 'atelierdecks.example', 'app.example'])
      expect(spaceOfHost(host, 'decks.example'), host).toBeNull()
  })
})

/** A server of the real h3 with the plugin and the middleware of the spaces, over a database of two spaces. */
describe('a server with the space addresses', () => {
  const dir = mkdtempSync(join(tmpdir(), 'space-addresses-'))
  const server = createServer()
  // The page waits here, so that two requests overlap.
  let arrivals = 0
  let release: () => void
  const together = new Promise<void>(resolve => release = resolve)

  interface Answer { status: number, space?: number, path?: string, side?: string, base?: string, cdn?: string, decks?: string, site?: string, name?: string | null, nested?: string }

  async function ask(host: string, path: string, method = 'GET'): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const sent = httpRequest({ port: (server.address() as AddressInfo).port, host: '127.0.0.1', path, method, headers: { host } }, async (response) => {
        const chunks: Uint8Array[] = []
        for await (const chunk of response)
          chunks.push(chunk)
        const text = new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer())
        resolve({ status: response.statusCode!, ...(response.statusCode === 200 ? JSON.parse(text) : {}) })
      })
      sent.on('error', reject).end()
    })
  }

  beforeAll(async () => {
    vi.stubEnv('NUXT_DATABASE_DRIVER', '')
    vi.stubEnv('NUXT_DATABASE_URL', '')
    vi.stubEnv('NUXT_PGLITE_DIR', join(dir, 'pglite'))
    vi.stubEnv('NUXT_STUDIO_URL', 'http://app.example')
    vi.stubEnv('NUXT_PUBLIC_DECKS_URL', 'http://decks.example')
    await databaseReady()
    const { spaces } = useInstanceStores()
    await spaces.create({ slug: 'ancien', name: 'Atelier' })
    await spaces.rename(2, 'atelier')
    await spaces.rename(1, 'lucaspoulain')
    await closeDatabase()
    vi.stubEnv('NUXT_SPACE_ADDRESSES', '1')

    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
    vi.stubGlobal('defineEventHandler', defineEventHandler)
    vi.stubGlobal('createError', createError)
    vi.stubGlobal('getRequestURL', getRequestURL)
    vi.stubGlobal('getCookie', getCookie)
    vi.stubGlobal('getRequestHeader', getRequestHeader)
    // As Nitro does: one copy of the configuration per request.
    vi.stubGlobal('useRuntimeConfig', (event?: any) => event ? event.context.config ??= { app: { baseURL: '/', cdnURL: '' }, public: { decksUrl: 'http://decks.example' } } : {})
    const { default: spacePathPlugin } = await import('../../layers/studio/server/plugins/space-path')
    const { default: spaceMiddleware } = await import('../../layers/studio/server/middleware/00.space')

    const h3App = createApp({
      onRequest: (event) => {
        event.$fetch = (async (path: string, options?: { baseURL?: string }) => `${options?.baseURL ?? '/'} ${path}`) as unknown as typeof event.$fetch
      },
    })
    h3App.use(spaceMiddleware)
    h3App.use(defineEventHandler(async (event) => {
      if (event.path === '/together') {
        if (++arrivals === 2)
          release()
        await together
      }
      const config = event.context.config ?? { app: {}, public: {} }
      return { space: event.context.space, path: event.path, side: requestSide(event), base: config.app.baseURL, cdn: config.app.cdnURL, decks: config.public.decksUrl, site: config.site?.url, slug: event.context.requestSpace?.slug, written: event.context.requestSpace?.written, nested: await event.$fetch('/api/projects') }
    }))
    ;(spacePathPlugin as unknown as (nitroApp: unknown) => void)({ h3App })
    server.on('request', toNodeListener(h3App))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  }, PGLITE_TIMEOUT)

  afterAll(async () => {
    server.close()
    await closeDatabase()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }, PGLITE_TIMEOUT)

  it('reads the space of a studio address, and hands the path without it to the routes', async () => {
    await expect(ask('app.example', '/atelier/edit/talk?draft')).resolves.toEqual({ status: 200, space: 2, path: '/edit/talk?draft', side: 'studio', base: '/atelier/', cdn: '/', decks: 'http://atelier.decks.example', site: 'http://app.example', slug: 'atelier', written: 'atelier', nested: '/atelier/ /api/projects' })
    await expect(ask('app.example', '/lucaspoulain')).resolves.toMatchObject({ space: 1, path: '/', base: '/lucaspoulain/' })
  })

  it('reaches the first space without a name', async () => {
    for (const [host, path] of [['app.example', '/api/projects'], ['app.example', '/'], ['decks.example', '/slides/talk'], ['127.0.0.1:3000', '/']] as const) {
      const answer = await ask(host, path)
      expect(answer, `${host}${path}`).toMatchObject({ status: 200, space: 1, path, slug: null, written: null, nested: '/ /api/projects' })
      expect(answer.base).toBeUndefined()
    }
  })

  it('keeps an earlier name for a read and a write, and answers under the current one', async () => {
    await expect(ask('app.example', '/ancien/api/presentations/talk')).resolves.toMatchObject({ space: 2, base: '/atelier/', slug: 'atelier', written: 'ancien' })
    await expect(ask('app.example', '/ancien/api/presentations/talk', 'PUT')).resolves.toMatchObject({ space: 2, path: '/api/presentations/talk' })
    await expect(ask('ancien.decks.example', '/api/presentations/talk')).resolves.toMatchObject({ space: 2, decks: 'http://atelier.decks.example', slug: 'atelier', written: 'ancien' })
  })

  it('answers 404 for a name that no space has had', async () => {
    for (const [host, path] of [['app.example', '/personne/edit/talk'], ['personne.decks.example', '/slides/talk']] as const)
      await expect(ask(host, path), `${host}${path}`).resolves.toEqual({ status: 404 })
  })

  it('reaches the first space, without a name, under a name that no space can take', async () => {
    await expect(ask('app.example', '/default/edit/talk')).resolves.toMatchObject({ space: 1, path: '/default/edit/talk' })
    for (const name of ['www', 'default', 'xn--caf-dma'])
      await expect(ask(`${name}.decks.example`, '/slides/talk'), name).resolves.toMatchObject({ status: 200, space: 1, side: 'decks', slug: null, written: null })
  })

  it('reads the space of a deck address in its host alone', async () => {
    await expect(ask('atelier.decks.example', '/slides/talk')).resolves.toMatchObject({ space: 2, path: '/slides/talk', side: 'decks', slug: 'atelier', base: '/', decks: 'http://atelier.decks.example' })
    await expect(ask('atelier.decks.example', '/lucaspoulain/slides/talk')).resolves.toMatchObject({ space: 2, path: '/lucaspoulain/slides/talk' })
  })

  it('keeps the space and the base of each of two requests at once', async () => {
    const [first, second] = await Promise.all([ask('app.example', '/lucaspoulain/together'), ask('app.example', '/atelier/together')])
    expect(first).toMatchObject({ space: 1, base: '/lucaspoulain/', nested: '/lucaspoulain/ /api/projects' })
    expect(second).toMatchObject({ space: 2, base: '/atelier/', nested: '/atelier/ /api/projects' })
  })

  it('reads the space of a collab socket in its query', async () => {
    const socket = (query: string) => spaceOfUpgrade({ url: `http://app.example/collab?deck=talk${query}` })
    await expect(socket('&space=atelier')).resolves.toBe(2)
    await expect(socket('&space=ancien')).resolves.toBe(2)
    await expect(socket('')).resolves.toBe(1)
    for (const name of ['personne', 'default', ''])
      await expect(socket(`&space=${name}`), name).rejects.toMatchObject({ status: 404 })
  })

  it('counts each subdomain of the deck origin as a deck origin, the studio aside', () => {
    expect(sideOfOrigin('http://atelier.decks.example')).toBe('decks')
    expect(sideOfOrigin('http://a.b.decks.example')).toBe('studio')
    vi.stubEnv('NUXT_STUDIO_URL', 'http://studio.decks.example')
    expect(sideOfOrigin('http://studio.decks.example')).toBe('studio')
    vi.stubEnv('NUXT_STUDIO_URL', 'http://app.example')
  })
})

describe('a server without the space addresses', () => {
  it('leaves the path and the subdomains as they are', async () => {
    vi.stubEnv('NUXT_STUDIO_URL', 'http://app.example')
    vi.stubEnv('NUXT_PUBLIC_DECKS_URL', 'http://decks.example')
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
    const { default: spacePathPlugin } = await import('../../layers/studio/server/plugins/space-path')
    const handler = () => {}
    const nitroApp = { h3App: { handler } }
    ;(spacePathPlugin as unknown as (app: unknown) => void)(nitroApp)
    expect(nitroApp.h3App.handler).toBe(handler)
    expect(sideOfOrigin('http://atelier.decks.example')).toBe('studio')
    vi.unstubAllEnvs()
  })

  it('leaves out the space that a socket names, and the host of a request', async () => {
    const cleanup = await useMigratedTestDb()
    await expect(spaceOfUpgrade({ url: 'http://app.example/collab?deck=talk&space=personne' })).resolves.toBe(1)
    // The host of a request stays unread: one that is not valid names no space.
    await expect(spaceOfRequest({ node: { req: { headers: { host: 'a b' } } }, context: {}, headers: {} } as any)).resolves.toEqual({ id: 1, slug: null, name: null, kind: null, written: null, suspension: null, closing: null })
    await cleanup()
  })
})
