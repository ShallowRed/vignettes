import type { PresentationData } from '../../packages/nuxt/src/runtime/types/presentation.ts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePresentation } from '../../packages/nuxt/src/runtime/composables/usePresentation.ts'

// The context of Nuxt, which a composable loses after the first `await` of a handler.
const nuxt = vi.hoisted(() => ({ inSetup: true, event: undefined as any, hostReading: false, load: async () => undefined as unknown }))
vi.mock('#imports', () => {
  const inContext = <T>(value: () => T) => () => {
    if (!nuxt.inSetup)
      throw new Error('called outside of the context of Nuxt')
    return value()
  }
  return {
    useRequestEvent: inContext(() => nuxt.event),
    useRuntimeConfig: inContext(() => ({ vignettes: { hostReading: nuxt.hostReading } })),
    useRequestFetch: inContext(() => async () => {
      await Promise.resolve()
      nuxt.inSetup = false
      return { content: '# Titre\n' }
    }),
    useAsyncData: (_key: string, load: () => Promise<unknown>) => {
      nuxt.load = load
      return {}
    },
    setResponseStatus: (event: any, status: number) => {
      event.status = status
    },
  }
})

beforeEach(() => Object.assign(nuxt, { inSetup: true, event: undefined, hostReading: false }))

async function load(options?: { draft?: boolean }): Promise<PresentationData> {
  usePresentation('titre', undefined, options)
  return await nuxt.load() as PresentationData
}

describe('the deck of a page', () => {
  it.each([['in the browser', undefined], ['in a server without a host that reads', { context: {} }]])('is read by its own process %s', async (_, event) => {
    nuxt.event = event
    expect((await load()).metadata.title).toBe('Titre')
  })

  it('is read by the host that provides the reading', async () => {
    const readPresentation = vi.fn(async () => ({ slides: [], frontmatter: { title: 'Lu par le serveur' } }))
    Object.assign(nuxt, { event: { context: { readPresentation } }, hostReading: true })
    expect((await load({ draft: true })).metadata.title).toBe('Lu par le serveur')
    expect(readPresentation).toHaveBeenCalledWith('# Titre\n', { slug: 'titre', draft: true })
  })

  it('answers the status of the host that refuses to read it', async () => {
    const readPresentation = async () => Promise.reject(Object.assign(new Error('too heavy'), { statusCode: 422 }))
    nuxt.event = { context: { readPresentation } }
    await expect(load()).rejects.toThrow('too heavy')
    expect(nuxt.event.status).toBe(422)
  })

  it('fails in a built server whose host gives no reading', () => {
    Object.assign(nuxt, { event: { context: {} }, hostReading: true })
    expect(() => usePresentation('titre')).toThrow('readPresentation')
  })
})
