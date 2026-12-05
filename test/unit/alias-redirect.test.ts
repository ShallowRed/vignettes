import { createEvent, getQuery } from 'h3'
import { describe, expect, it, vi } from 'vitest'

const sendRedirect = vi.fn()
vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('getQuery', getQuery)
vi.stubGlobal('sendRedirect', sendRedirect)
vi.mock('../../layers/studio/server/utils/config', () => ({ serverConfig: () => ({ bundle: { enabled: false } }) }))
vi.mock('../../layers/studio/server/utils/sources', () => ({
  deckDirectory: { resolveAlias: async (name: string) => name === 'bilan-2026' ? { slug: 'bilan-2026', alias: 'bilan' } : undefined },
}))

const { default: aliasRedirect } = await import('../../layers/studio/server/middleware/alias-redirect')

const request = (url: string) => createEvent({ method: 'GET', url, headers: {} } as any, {} as any)

describe('the redirection of a slug to its alias', () => {
  it('sends /slides/<slug> of a deck with an alias to /p/<alias> for this time only (302)', async () => {
    await aliasRedirect(request('/slides/bilan-2026'))
    expect(sendRedirect).toHaveBeenCalledWith(expect.anything(), '/p/bilan', 302)
  })

  it('leaves the draft view and a deck without an alias on their path', async () => {
    sendRedirect.mockClear()
    await aliasRedirect(request('/slides/bilan-2026?draft'))
    await aliasRedirect(request('/slides/talk'))
    expect(sendRedirect).not.toHaveBeenCalled()
  })
})
