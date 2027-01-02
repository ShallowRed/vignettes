import { createHash } from 'node:crypto'
import { DECK_MESSAGES, SPEAKER_VIEW_SCRIPT_HASHES, speakerViewPage } from '@vignettes/core/render'
import { createEvent, getRequestProtocol, getRequestURL, getResponseHeader, setResponseHeader } from 'h3'
import { describe, expect, it, vi } from 'vitest'
import { installedSpeakerView } from './helpers/fixtures'
import { pageRoutes, samplePath } from './helpers/nitro-routes'

vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
vi.stubGlobal('getRequestProtocol', getRequestProtocol)
vi.stubGlobal('getRequestURL', getRequestURL)
vi.stubGlobal('setResponseHeader', setResponseHeader)
const runtimeApp: { cdnURL: string } = { cdnURL: '' }
vi.stubGlobal('useRuntimeConfig', () => ({ app: runtimeApp, public: { decksUrl: 'https://atelier.decks.example.org' } }))

const { default: securityHeaders } = await import('../../layers/studio/server/plugins/security-headers')
const { readTelemetryOrigins } = await import('../../layers/studio/server/utils/config')

type Hook = (...args: any[]) => void
const hooks: Record<string, Hook> = {}
;(securityHeaders as (app: unknown) => void)({ hooks: { hook: (name: string, fn: Hook) => (hooks[name] = fn) } })

function request(headers: Record<string, string> = {}, url = '/') {
  const headersSent: Record<string, unknown> = {}
  const res = { setHeader: (name: string, value: unknown) => (headersSent[name.toLowerCase()] = value), getHeader: (name: string) => headersSent[name.toLowerCase()] }
  return createEvent({ method: 'GET', url, headers } as any, res as any)
}

describe('readTelemetryOrigins', () => {
  it('reads the origin of an address and of a DSN', () => {
    expect(readTelemetryOrigins({
      NUXT_PUBLIC_UMAMI_HOST: 'https://stats.example.org/',
      NUXT_PUBLIC_UMAMI_STUDIO_WEBSITE_ID: 'studio',
      NUXT_PUBLIC_ERROR_TRACKING_DSN: 'https://key@errors.example.org/1',
    })).toEqual(['https://stats.example.org', 'https://errors.example.org'])
  })

  it('names a service once', () => {
    expect(readTelemetryOrigins({
      NUXT_PUBLIC_UMAMI_HOST: 'https://telemetry.example.org',
      NUXT_PUBLIC_UMAMI_DECKS_WEBSITE_ID: 'decks',
      NUXT_PUBLIC_ERROR_TRACKING_DSN: 'https://key@telemetry.example.org/1',
    })).toEqual(['https://telemetry.example.org'])
  })

  it.each(['', '   ', 'foo:bar', 'http://stats.example.org', 'not an address'])('leaves out %j', (value) => {
    expect(readTelemetryOrigins({ NUXT_PUBLIC_UMAMI_HOST: value, NUXT_PUBLIC_UMAMI_STUDIO_WEBSITE_ID: 'studio' })).toEqual([])
  })

  it('leaves out an Umami address without a website, which measures nothing', () => {
    expect(readTelemetryOrigins({ NUXT_PUBLIC_UMAMI_HOST: 'https://stats.example.org' })).toEqual([])
  })

  it('reads nothing without a variable', () => {
    expect(readTelemetryOrigins({})).toEqual([])
  })
})

describe('the security headers plugin', () => {
  it('sets HSTS on a request the proxy received over https only', () => {
    const secure = request({ 'x-forwarded-proto': 'https' })
    hooks.request!(secure)
    expect(getResponseHeader(secure, 'strict-transport-security')).toBe('max-age=63072000; includeSubDomains')
    const plain = request()
    hooks.request!(plain)
    expect(getResponseHeader(plain, 'strict-transport-security')).toBeUndefined()
  })

  it('gives the nonce to the renderer\'s scripts, never to the rendered body', () => {
    const event = request()
    const html = {
      head: ['<script type="importmap">{}</script><script type="module" src="/_nuxt/entry.js"></script>'],
      body: ['<div id="__nuxt"><script>injected()</script></div>'],
      bodyAppend: ['<script>window.__NUXT__={}</script>'],
    }
    hooks['render:html']!(html, { event })
    const policy = getResponseHeader(event, 'content-security-policy') as string
    const nonce = /'nonce-([^']+)'/.exec(policy)![1]
    expect(html.head[0]).toBe(`<script nonce="${nonce}" type="importmap">{}</script><script nonce="${nonce}" type="module" src="/_nuxt/entry.js"></script>`)
    expect(html.bodyAppend[0]).toBe(`<script nonce="${nonce}">window.__NUXT__={}</script>`)
    expect(html.body[0]).toBe('<div id="__nuxt"><script>injected()</script></div>')
  })

  function policyOf(url: string, headers: Record<string, string> = {}) {
    const event = request(headers, url)
    hooks['render:html']!({ head: [], body: [], bodyAppend: [] }, { event })
    return getResponseHeader(event, 'content-security-policy') as string
  }

  it('lets a page show the page of a deck and the editor in a frame, and no page of the studio', () => {
    const framed = pageRoutes().filter((route) => {
      const policy = policyOf(samplePath(route.split(' ')[1]!))
      expect(policy, route).toMatch(/(?:^|; )frame-ancestors '(?:self|none)'(?:;|$)/)
      return policy.includes('frame-ancestors \'self\'')
    })
    expect(framed.sort()).toEqual(['GET /editor-frame', 'GET /p/[alias]', 'GET /slides/[slug]', 'GET /unlock/[slug]'])
  })

  it('with a deck origin, shows the editor to the studio alone, and the deck origin alone in a page of the studio', () => {
    vi.stubEnv('NUXT_STUDIO_URL', 'https://app.example.org')
    vi.stubEnv('NUXT_PUBLIC_DECKS_URL', 'https://decks.example.org')
    const [studio, decks] = [{ host: 'app.example.org' }, { host: 'atelier.decks.example.org' }]
    const [editor, deck, ...pages] = [policyOf('/editor-frame', decks), policyOf('/slides/talk', decks), policyOf('/edit/talk', studio), policyOf('/trash', studio)]
    vi.unstubAllEnvs()
    expect(editor).toContain('; frame-ancestors https://app.example.org;')
    expect(deck).toContain('; frame-ancestors \'self\';')
    for (const policy of [editor, deck])
      expect(policy).toContain('; frame-src \'self\' https: ')
    for (const policy of pages) {
      expect(policy).toContain('; frame-src https://atelier.decks.example.org;')
      expect(policy).toContain('; frame-ancestors \'none\';')
    }
  })

  it('draws a new nonce for each page', () => {
    const policies = [request(), request()].map((event) => {
      hooks['render:html']!({ head: [], body: [], bodyAppend: [] }, { event })
      return getResponseHeader(event, 'content-security-policy')
    })
    expect(policies[0]).not.toBe(policies[1])
  })

  it('drops the x-powered-by header of the renderer', () => {
    const response = { headers: { 'content-type': 'text/html', 'x-powered-by': 'Nuxt' } }
    hooks['render:response']!(response)
    expect(response.headers).toEqual({ 'content-type': 'text/html' })
  })

  it('keeps connect-src on the origin of the page without a telemetry service', () => {
    vi.stubEnv('NUXT_PUBLIC_UMAMI_HOST', undefined)
    vi.stubEnv('NUXT_PUBLIC_ERROR_TRACKING_DSN', undefined)
    const event = request()
    hooks['render:html']!({ head: [], body: [], bodyAppend: [] }, { event })
    vi.unstubAllEnvs()
    const policy = getResponseHeader(event, 'content-security-policy') as string
    expect(policy).toContain('connect-src \'self\';')
  })

  it('adds the telemetry services to connect-src, and to no other directive', () => {
    vi.stubEnv('NUXT_PUBLIC_UMAMI_HOST', 'https://stats.example.org')
    vi.stubEnv('NUXT_PUBLIC_UMAMI_STUDIO_WEBSITE_ID', 'studio')
    vi.stubEnv('NUXT_PUBLIC_ERROR_TRACKING_DSN', 'https://key@errors.example.org/1')
    const event = request()
    hooks['render:html']!({ head: [], body: [], bodyAppend: [] }, { event })
    vi.unstubAllEnvs()
    const policy = getResponseHeader(event, 'content-security-policy') as string
    expect(policy).toContain('connect-src \'self\' https://stats.example.org https://errors.example.org;')
    expect(policy.match(/stats\.example\.org/g)).toHaveLength(1)
    expect(policy.match(/errors\.example\.org/g)).toHaveLength(1)
  })

  it('keeps the policy of a page without a static origin', async () => {
    const { pagePolicy } = await import('../../layers/studio/server/utils/security-headers')
    const hashes = Object.values(SPEAKER_VIEW_SCRIPT_HASHES).map(hash => `'${hash}'`).join(' ')
    const local = 'http://localhost:* http://127.0.0.1:*'
    expect(pagePolicy('n', [], { ancestors: '\'none\'' })).toBe([
      'default-src \'self\'',
      `script-src 'self' 'nonce-n' ${hashes} 'unsafe-eval'`,
      'style-src \'self\' \'unsafe-inline\'',
      `img-src 'self' data: blob: https: ${local}`,
      'font-src \'self\' data:',
      `media-src 'self' blob: https: ${local}`,
      `frame-src 'self' https: ${local}`,
      'connect-src \'self\'',
      'worker-src \'self\' blob:',
      'frame-ancestors \'none\'',
      'base-uri \'self\'',
      'object-src \'none\'',
      'form-action \'self\'',
    ].join('; '))
  })

  it('adds the build and the fonts of the static origin to their directives, and to no other', () => {
    runtimeApp.cdnURL = 'https://instance-static.s3.fr-par.scw.cloud/'
    const event = request()
    hooks['render:html']!({ head: [], body: [], bodyAppend: [] }, { event })
    runtimeApp.cdnURL = ''
    const directives = Object.fromEntries((getResponseHeader(event, 'content-security-policy') as string)
      .split('; ')
      .map(directive => [directive.split(' ')[0], directive]))
    const build = 'https://instance-static.s3.fr-par.scw.cloud/_nuxt/'
    const fonts = 'https://instance-static.s3.fr-par.scw.cloud/_fonts/'
    const publicFonts = 'https://instance-static.s3.fr-par.scw.cloud/themes/dsfr/fonts/'
    for (const name of ['default-src', 'script-src', 'style-src', 'font-src', 'connect-src'])
      expect(directives[name]!.split(' ')).toContain(build)
    expect(directives['font-src']!.split(' ')).toEqual(expect.arrayContaining([fonts, publicFonts]))
    expect(Object.values(directives).join(' ').match(/https:\/\/instance-static\S*/g)).toEqual([build, build, build, build, fonts, publicFonts, build])
  })

  it('lets the inline script of the installed reveal.js speaker view run, in each deck language', () => {
    const hashes = Object.fromEntries(Object.entries(DECK_MESSAGES).map(([lang, messages]) => {
      const script = /<script>([\s\S]*?)<\/script>/.exec(speakerViewPage(installedSpeakerView(), messages))![1]!
      return [lang, `sha256-${createHash('sha256').update(script).digest('base64')}`]
    }))
    expect(SPEAKER_VIEW_SCRIPT_HASHES).toEqual(hashes)
  })
})

describe('staticAssetSources', async () => {
  const { staticAssetSources } = await import('../../layers/studio/server/utils/security-headers')

  it('names the build directory and the fonts under the static url', () => {
    expect(staticAssetSources('https://cdn.example.org/app/')).toEqual({
      build: 'https://cdn.example.org/app/_nuxt/',
      fonts: ['https://cdn.example.org/app/_fonts/', 'https://cdn.example.org/app/themes/dsfr/fonts/'],
    })
  })

  it('gives none without a static url', () => {
    expect(staticAssetSources(undefined)).toBeUndefined()
  })
})
