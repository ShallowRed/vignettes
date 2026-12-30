import type { FrameMessage, StudioMessage } from '#shared/editor-frame/messages'
import { EDITOR_FRAME_VERSION, FrameMessageSchema, FrameReadySchema, PortOfferSchema, previewWidth, readFrameMessage, readStudioMessage, StudioMessageSchema } from '#shared/editor-frame/messages'
import { describe, expect, it } from 'vitest'

const held = { text: '# Bilan', replacement: 0 }
const bar = { width: 640, slide: { h: 2, v: 0 }, follow: true, steps: false, covered: false }
const appearance = { locale: 'fr', dark: false, uiTheme: 'vignettes' }
const names = { folders: ['equipe'], staleThemes: [] }

// One message of each type: the test below fails until a new type is written here.
const FROM_FRAME: { [Type in FrameMessage['type']]: Extract<FrameMessage, { type: Type }> } = {
  'text': { type: 'text', held },
  'modified': { type: 'modified', replacement: 0 },
  'taken': { type: 'taken', id: 1, held },
  'connection': { type: 'connection', status: 'connected', arrived: true, confirmed: false },
  'peers': { type: 'peers', peers: [{ key: 'ana', name: 'Ana', color: '#e6194b', self: false }] },
  'published': { type: 'published' },
  'stopped': { type: 'stopped', cause: 'closed', text: '# Bilan' },
  'bar': { type: 'bar', bar },
  'preference': { type: 'preference', name: 'wrap', on: true },
  'source-width': { type: 'source-width', width: 60 },
  'event': { type: 'event', event: { name: 'panel-opened', data: { panel: 'help' } } },
  'save': { type: 'save' },
  'ask': { type: 'ask', id: 2, ask: { kind: 'ticket' } },
  'alive': { type: 'alive' },
}

const FROM_STUDIO: { [Type in StudioMessage['type']]: Extract<StudioMessage, { type: Type }> } = {
  'start': {
    type: 'start',
    start: {
      slug: 'bilan',
      space: 1,
      shared: true,
      writable: true,
      ...held,
      appearance,
      names,
      preferences: { wrap: true, outline: false, thumbnails: false, width: 50 },
      steps: false,
      editOnSlide: false,
      person: { name: 'Ana', login: 'ana' },
    },
  },
  'appearance': { type: 'appearance', appearance },
  'names': { type: 'names', names },
  'bar-size': { type: 'bar-size', width: 420, height: 44 },
  'steps': { type: 'steps', on: true },
  'toggle-follow': { type: 'toggle-follow' },
  'replace': { type: 'replace', text: '# Avant', replacement: 1 },
  'take': { type: 'take', id: 1 },
  'answer': { type: 'answer', id: 2, answer: { kind: 'ticket', ticket: 'sealed' } },
}

describe('the messages of the frame of the editor', () => {
  it('reads each message of the two sides', () => {
    expect(FrameMessageSchema.options).toHaveLength(Object.keys(FROM_FRAME).length)
    expect(StudioMessageSchema.options).toHaveLength(Object.keys(FROM_STUDIO).length)
    for (const message of Object.values(FROM_FRAME))
      expect(readFrameMessage(message)).toEqual(message)
    for (const message of Object.values(FROM_STUDIO))
      expect(readStudioMessage(message)).toEqual(message)
  })

  it('carries a file and its bytes', () => {
    const file = new File(['<svg/>'], 'plan.svg', { type: 'image/svg+xml' })
    expect(readFrameMessage({ type: 'ask', id: 1, ask: { kind: 'image', file } })).toMatchObject({ ask: { file } })
    const blob = new Blob(['<svg/>'], { type: 'image/svg+xml' })
    expect(readStudioMessage({ type: 'answer', id: 1, answer: { kind: 'file', blob } })).toMatchObject({ answer: { blob } })
  })

  it.each<[string, unknown]>([
    ['nothing', undefined],
    ['a text', 'publish'],
    ['no type', { held }],
    ['an unknown type', { type: 'publish' }],
    ['a message of the edit page', FROM_STUDIO.replace],
    ['a field of its own', { type: 'published', slug: 'other' }],
    ['a text without its replacement', { type: 'text', held: { text: '# Bilan' } }],
    ['a replacement below zero', { type: 'modified', replacement: -1 }],
    ['a slide that is a text', { type: 'bar', bar: { ...bar, slide: '#/1/0' } }],
    ['a slide below zero', { type: 'bar', bar: { ...bar, slide: { h: -1, v: 0 } } }],
    ['a slide between two', { type: 'bar', bar: { ...bar, slide: { h: 1.5, v: 0 } } }],
    ['a width that is no number', { type: 'bar', bar: { ...bar, width: Number.NaN } }],
    ['a color that is a style', { type: 'peers', peers: [{ key: 'ana', name: 'Ana', color: 'url(https://x.example)', self: false }] }],
    ['an image that is no file', { type: 'ask', id: 1, ask: { kind: 'image', file: { name: 'plan.svg' } } }],
    ['a request of another kind', { type: 'ask', id: 1, ask: { kind: 'publish' } }],
    ['an event of the edit page', { type: 'event', event: { name: 'deck-published', data: {} } }],
    ['a panel of the edit page', { type: 'event', event: { name: 'panel-opened', data: { panel: 'history' } } }],
    ['a preference of the edit page', { type: 'preference', name: 'steps', on: true }],
  ])('leaves out %s', (_, data) => {
    expect(readFrameMessage(data)).toBeNull()
  })

  it('opens the port to a page of the same version alone, which reads that the other one differs', () => {
    const version = EDITOR_FRAME_VERSION + 1
    expect(FrameReadySchema.safeParse({ type: 'vignettes-editor-ready', version, load: 'a' }).success).toBe(true)
    expect(PortOfferSchema.safeParse({ type: 'vignettes-editor-port', version }).success).toBe(false)
  })

  it('keeps the width of the preview within the frame', () => {
    expect([-20, 300, 5000].map(width => previewWidth(width, 1000))).toEqual([0, 300, 1000])
  })
})
