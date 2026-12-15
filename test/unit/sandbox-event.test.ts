import type { SandboxEvent } from '../../site/app/utils/sandbox-events.ts'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSandboxEvent } from '../../site/app/composables/useSandboxEvent.ts'
import { SANDBOX_EVENTS } from '../../site/app/utils/sandbox-events.ts'
import { propertyTypes } from './helpers/event-schemas.ts'

// One event of each name, the editor ones first.
const EVENTS: SandboxEvent[] = [
  ['editor-inserted', { kind: 'slide', template: 'cover', via: 'toolbar' }],
  ['editor-inserted', { kind: 'component', name: 'Quote', via: 'help' }],
  ['editor-inserted', { kind: 'image', source: 'file', via: 'paste' }],
  ['layout-applied', { via: 'proposal' }],
  ['panel-opened', { panel: 'outline' }],
  ['sandbox-downloaded', { format: 'zip' }],
  ['sandbox-opened', { format: 'md' }],
  ['sandbox-exported', { format: 'pptx' }],
  ['contact-opened', {}],
]

let umami: { host: string, websiteId: string }
let sent: { address: string, payload: Record<string, unknown> }[]

/** A page of the sandbox, at an address whose query and fragment name a slide of the person. */
function open({ path = '/fr/bac-a-sable/presenter', search = '', referrer = 'https://vignettes.io/fr/bac-a-sable', type = 'navigate' } = {}) {
  vi.stubGlobal('useRoute', () => ({ matched: [{ path }] }))
  vi.stubGlobal('location', { hostname: 'vignettes.io', origin: 'https://vignettes.io', pathname: path, search, hash: '#/secret' })
  vi.stubGlobal('document', { referrer, title: 'Secret' })
  vi.stubGlobal('performance', { getEntriesByType: () => [{ type }] })
  return useSandboxEvent()
}

beforeEach(() => {
  umami = { host: 'https://stats.test/', websiteId: 'site' }
  sent = []
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { umami } }))
  vi.stubGlobal('navigator', { language: 'fr-FR' })
  vi.stubGlobal('screen', { width: 1440, height: 900 })
  vi.stubGlobal('fetch', async (address: string, { body }: { body: string }) => void sent.push({ address, payload: JSON.parse(body).payload }))
})
afterEach(() => vi.unstubAllGlobals())

describe('the events of the sandbox', () => {
  it('go to Umami under the address of their page, with their data alone', () => {
    expect([...new Set(EVENTS.map(([name]) => name))]).toEqual(Object.keys(SANDBOX_EVENTS))
    const { track } = open({ path: '/fr/bac-a-sable', search: '?slide=secret' })
    for (const event of EVENTS)
      track(...event)
    expect(sent).toEqual(EVENTS.map(([name, data]) => ({
      address: 'https://stats.test/api/send',
      payload: { website: 'site', hostname: 'vignettes.io', language: 'fr-FR', screen: '1440x900', url: '/fr/bac-a-sable', title: '/fr/bac-a-sable', referrer: '', name, data },
    })))
  })

  it('take each data property from a fixed list, and none besides', () => {
    expect(Object.entries(SANDBOX_EVENTS).flatMap(([name, schema]) => propertyTypes(schema, name)).filter(type => !/: (?:enum|literal)$/.test(type))).toEqual([])
    const { track } = open()
    for (const [name, data] of EVENTS)
      track(...[name, { ...data, text: 'Secret' }] as unknown as SandboxEvent)
    track('editor-inserted', { kind: 'component', name: 'Secret', via: 'toolbar' })
    track('sandbox-opened', { format: 'secret.md' as never })
    track('panel-opened', { panel: 'history' as never })
    expect(sent).toEqual([])
  })

  it('stay in the browser on a build without a Umami service', () => {
    umami = { host: '', websiteId: '' }
    const { track, trackPresentation } = open()
    track('contact-opened', {})
    trackPresentation(false)
    expect(sent).toEqual([])
  })

  it('hold each event that the editor gives to its host', () => {
    const src = fileURLToPath(new URL('../../packages/editor/src', import.meta.url))
    const names = (readdirSync(src, { recursive: true }) as string[])
      .filter(file => /\.(?:ts|vue)$/.test(file))
      .flatMap(file => [...readFileSync(`${src}/${file}`, 'utf8').matchAll(/track\('([^']+)'/g)].map(([, name]) => name))
    expect(names).not.toEqual([])
    expect(names.filter(name => !(name! in SANDBOX_EVENTS))).toEqual([])
  })
})

describe('the page view of a presentation', () => {
  it('goes once, under the address of the page', () => {
    open({ search: '?slide=secret' }).trackPresentation(false)
    expect(sent.map(({ payload }) => payload)).toEqual([expect.objectContaining({ url: '/fr/bac-a-sable/presenter', title: '/fr/bac-a-sable/presenter', referrer: '' })])
    expect(JSON.stringify(sent)).not.toMatch(/secret/i)
  })

  it.each([
    ['the frames of the speaker view', {}, true],
    ['the print view', { search: '?print-pdf' }, false],
    ['the way back from the print view', { referrer: 'https://vignettes.io/fr/bac-a-sable/presenter?print-pdf' }, false],
    ['a reload', { type: 'reload' }, false],
  ])('does not go for %s', (_, page, speakerViewFrame) => {
    open(page).trackPresentation(speakerViewFrame)
    expect(sent).toEqual([])
  })
})
