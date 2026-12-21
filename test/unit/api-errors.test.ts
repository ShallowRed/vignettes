import { describe, expect, it, vi } from 'vitest'
import { stubH3Globals } from './helpers/server-db'

stubH3Globals()
vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

const { default: apiErrors } = await import('../../layers/studio/server/plugins/api-errors')

/** The handler the plugin hooks on `error`. */
function errorHook() {
  let hook: ((error: Error, context: { event?: unknown }) => Promise<void>) | undefined
  ;(apiErrors as (app: unknown) => void)({ hooks: { hook: (_: string, fn: typeof hook) => (hook = fn) } })
  return hook!
}

describe('the API error log', () => {
  it('logs the error a server error wraps, with the line the client got', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const cause = new Error('bucket unreachable')
    const failure = Object.assign(new Error('The image storage did not accept the file'), {
      statusCode: 503,
      statusMessage: 'The image storage did not accept the file',
      cause,
    })
    await errorHook()(failure, { event: { method: 'POST', path: '/api/media?deck=notes' } })
    expect(error).toHaveBeenCalledWith('[api] POST /api/media 503 The image storage did not accept the file (anonymous from 127.0.0.1)', cause)
    error.mockRestore()
  })

  it('names the space of the request, but the first, once its context has ended', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const refusal = Object.assign(new Error('Forbidden'), { statusCode: 403, statusMessage: 'Forbidden' })
    for (const space of [1, 2])
      await errorHook()(refusal, { event: { method: 'GET', path: '/api/projects', context: { space, actor: { role: 'anonymous' } } } })
    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      '[api] GET /api/projects 403 Forbidden (anonymous from 127.0.0.1)',
      '[api] GET /api/projects in space 2 403 Forbidden (anonymous from 127.0.0.1)',
    ])
    warn.mockRestore()
  })
})
