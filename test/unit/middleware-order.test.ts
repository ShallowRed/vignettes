import { readdirSync } from 'node:fs'
import process from 'node:process'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { useStores } from '../../layers/studio/server/utils/db'
import { useDbContent, useDeckMeta, usePermissionStore } from '../../layers/studio/server/utils/sources'
import { withSpace } from '../../layers/studio/server/utils/space'
import { anon, asUser, seedAccount, stubH3Globals, useMigratedTestDb } from './helpers/server-db'

// A request reaches the stores in the space that the first middleware sets.
// These tests run outside `withSpace`: as Nitro does with
// `experimental.asyncContext`, `useEvent()` hands the event of the request.
stubH3Globals()
let event: any
vi.stubGlobal('useEvent', () => {
  if (!event)
    throw new Error('Nitro request context is not available.')
  return event
})
vi.stubGlobal('getRequestURL', (e: any) => new URL(`http://${e.headers?.host ?? 'app.example'}${e.path ?? '/'}`))
vi.stubGlobal('useRuntimeConfig', () => ({ public: {}, session: { maxAge: 8 * 60 * 60, seal: { ttl: 2 * 60 * 60 * 1000 } } }))
process.env.NUXT_SESSION_PASSWORD = 'middleware-order-password-with-32-chars'

const MIDDLEWARE_DIR = new URL('../../layers/studio/server/middleware/', import.meta.url)
const { default: space } = await import('../../layers/studio/server/middleware/00.space')
const { default: origins } = await import('../../layers/studio/server/middleware/01.origins')

let cleanup: () => Promise<void>
beforeAll(async () => {
  process.env.NUXT_PUBLIC_DECKS_URL = 'http://decks.example'
  process.env.NUXT_STUDIO_URL = 'http://app.example'
  cleanup = await useMigratedTestDb()
  await withSpace(1, async () => {
    await seedAccount(2, 'ana', 'viewer')
    await useDbContent().writer.save({ slug: 'secret', raw: '---\ntitle: Secret\n---\n\n# Secret', actor: 'unknown', accessFromText: true })
    await useDeckMeta().update('secret', { title: 'Secret', status: 'private', published: true })
    await usePermissionStore().set('secret', 2, 'viewer', 'boss')
  })
})

afterAll(async () => {
  event = undefined
  delete process.env.NUXT_PUBLIC_DECKS_URL
  delete process.env.NUXT_STUDIO_URL
  await cleanup()
})

describe('the middlewares of the studio', () => {
  it('start with the one that sets the space, in the order Nitro sorts them', () => {
    const files = readdirSync(MIDDLEWARE_DIR).sort((a, b) => a.localeCompare(b))
    expect(files.slice(0, 2)).toEqual(['00.space.ts', '01.origins.ts'])
  })

  it('reach no store before the space is set', () => {
    event = anon({ context: {} })
    expect(() => useStores()).toThrow(/outside a space/)
    event = undefined
    expect(() => useStores()).toThrow(/outside a space/)
  })

  it('send a deck page of the studio to the deck origin with a ticket, read in the space of the request', async () => {
    event = asUser(2, 'ana', {
      context: {},
      method: 'GET',
      path: '/slides/secret',
      headers: { 'host': 'app.example', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'same-origin' },
    })
    await space(event)
    expect(event.context.space).toBe(1)
    await origins(event)
    const target = new URL(event.redirectedTo)
    expect(`${target.origin}${target.pathname}`).toBe('http://decks.example/deck-pass')
    expect(target.searchParams.get('to')).toBe('/slides/secret')
  })
})
