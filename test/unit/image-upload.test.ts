import type { TransactionSpec } from '@codemirror/state'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { PLACEHOLDER_IMAGE } from '@vignettes/core/deck'
import { sniffImageType } from '@vignettes/core/media'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { imageUploadFailure } from '../../layers/studio/src/utils/image-upload-failure'
import { useImageInput } from '../../packages/editor/src/composables/useImageInput'
import { imageDirectiveInsertion } from '../../packages/editor/src/utils/editor-commands'
import { deckStructure } from '../../packages/editor/src/utils/editor-slides'

function insertAt(doc: string, at: number) {
  const state = EditorState.create({ doc })
  const next = state.update(imageDirectiveInsertion(state, at, '/media/abc.png')).state
  return { doc: next.doc.toString(), caret: next.selection.main.head }
}

describe('imageDirectiveInsertion', () => {
  it('inserts the directive at the caret of an empty line, the caret after it', () => {
    const doc = '# Title\n\n::Image{src="/media/abc.png" alt=""}\n::\n'
    expect(insertAt('# Title\n\n', 9)).toEqual({ doc, caret: doc.length })
  })

  it('opens a paragraph after text on the caret line', () => {
    expect(insertAt('Some text', 9).doc).toBe('Some text\n\n::Image{src="/media/abc.png" alt=""}\n::\n')
  })

  it('moves an insertion inside the frontmatter after it', () => {
    expect(insertAt('---\ntitle: T\n---\n', 5).doc).toBe('---\ntitle: T\n---\n\n::Image{src="/media/abc.png" alt=""}\n::\n\n')
  })
})

describe('an image kept once the text takes none', () => {
  it('is named to the person, unless the host says nothing of a closed editor', async () => {
    const add = vi.fn()
    vi.stubGlobal('useToast', () => ({ add }))
    const { insertImages } = useImageInput({
      writable: ref(true),
      keep: async () => '/media/abc.png',
      refused: () => ({ title: 'refused' }),
      notInserted: (file, closed) => closed ? undefined : { title: file.name },
    })
    const view = (readOnly: boolean, isConnected: boolean) => ({ state: { readOnly }, dom: { isConnected } }) as unknown as EditorView
    await insertImages(view(false, false), [{ name: 'closed.png' } as File], 'toolbar')
    await insertImages(view(true, true), [{ name: 'read-only.png' } as File], 'toolbar')
    expect(add.mock.calls.map(([notice]) => notice.title)).toEqual(['read-only.png'])
    vi.unstubAllGlobals()
  })
})

describe('an image brought into a slide that shows the placeholder image', () => {
  const doc = `## Un\n\n:layout{media="right" src="${PLACEHOLDER_IMAGE}"}\n\nTexte\n\n`
  const images = (...names: string[]) => names.map(name => ({ name, type: 'image/png' })) as File[]
  const slide = () => ({
    state: EditorState.create({ doc, selection: { anchor: doc.length }, extensions: deckStructure((key: string) => key) }),
    dom: { isConnected: true },
    dispatch(change: TransactionSpec) {
      this.state = this.state.update(change).state
    },
    focus() {},
    posAtCoords: () => doc.indexOf('Texte') + 'Texte'.length,
  })
  const imageInput = () => useImageInput({ writable: ref(true), keep: async file => `/media/${file.name}`, refused: () => ({ title: '' }), notInserted: () => undefined })

  beforeEach(() => vi.stubGlobal('useToast', () => ({ add: vi.fn() })))
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('takes its place, and the next one goes in at the caret', async () => {
    const view = slide()
    await imageInput().insertImages(view as unknown as EditorView, images('a.png', 'b.png'), 'toolbar')
    expect(view.state.doc.toString()).toBe('## Un\n\n:layout{media="right" src="/media/a.png"}\n\nTexte\n\n::Image{src="/media/b.png" alt=""}\n::\n')
  })

  it('goes in at the point of a drop in the text, and leaves the placeholder image', async () => {
    const handlers = vi.spyOn(EditorView, 'domEventHandlers')
    imageInput()
    const view = slide()
    const event = { dataTransfer: { files: images('a.png') }, preventDefault() {} } as unknown as DragEvent
    const { drop } = handlers.mock.calls[0]![0] as { drop: (event: DragEvent, view: EditorView) => boolean }
    drop(event, view as unknown as EditorView)
    await vi.waitFor(() => expect(view.state.doc.toString()).toContain('/media/a.png'))
    expect(view.state.doc.toString()).toBe(`## Un\n\n:layout{media="right" src="${PLACEHOLDER_IMAGE}"}\n\nTexte\n\n::Image{src="/media/a.png" alt=""}\n::\n\n\n`)
  })
})

describe('imageUploadFailure', () => {
  const t = (key: string, named?: Record<string, unknown>) => `${key} ${JSON.stringify(named ?? {})}`
  const file = { name: 'plan.bmp', size: 12.34 * 2 ** 20 } as File
  const refused = (reason: string) => ({ data: { statusMessage: 'Server text', data: { reason } } })

  it('names the file and the accepted formats for a refused type', () => {
    expect(imageUploadFailure(refused('type'), file, t, 'fr')).toEqual({
      title: 'editor.imageUpload.failed {"name":"plan.bmp"}',
      description: 'editor.imageUpload.type {"formats":"PNG, JPG, WEBP, GIF, SVG, AVIF"}',
    })
  })

  it('gives the weight of the file and the limit for a refused size', () => {
    expect(imageUploadFailure(refused('size'), file, t, 'fr').description).toBe('editor.imageUpload.size {"size":"12,3","limit":10}')
  })

  it('names a content that does not match its extension', () => {
    expect(imageUploadFailure(refused('content'), file, t, 'en').description).toBe('editor.imageUpload.content {}')
  })

  it('names a storage failure', () => {
    expect(imageUploadFailure(refused('storage'), file, t, 'en').description).toBe('editor.imageUpload.storage {}')
  })

  it('shows the server message for another refusal, and none without an answer', () => {
    expect(imageUploadFailure({ data: { statusMessage: 'Forbidden' } }, file, t, 'en').description).toBe('Forbidden')
    expect(imageUploadFailure(new TypeError('Failed to fetch'), file, t, 'en').description).toBeUndefined()
  })
})

describe('sniffImageType', () => {
  const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap(part => typeof part === 'string' ? [...new TextEncoder().encode(part)] : part))

  it('reads the signature of each binary format', () => {
    expect(sniffImageType(bytes([0x89], 'PNG\r\n\x1A\n', [0, 0]))).toBe('image/png')
    expect(sniffImageType(bytes([0xFF, 0xD8, 0xFF, 0xE0]))).toBe('image/jpeg')
    expect(sniffImageType(bytes('GIF89a', [1, 0]))).toBe('image/gif')
    expect(sniffImageType(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '))).toBe('image/webp')
    expect(sniffImageType(bytes([0, 0, 0, 24], 'ftypmif1', [0, 0, 0, 0], 'mif1avif'))).toBe('image/avif')
  })

  it('finds the svg root after the XML prolog', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>'
    expect(sniffImageType(bytes(svg))).toBe('image/svg+xml')
    expect(sniffImageType(bytes('\uFEFF<?xml version="1.0"?>\n<!-- logo -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n', svg))).toBe('image/svg+xml')
  })

  it('refuses text with another root, a doctype that declares entities, and unknown bytes', () => {
    expect(sniffImageType(bytes('<html><svg></svg></html>'))).toBeUndefined()
    expect(sniffImageType(bytes('<!DOCTYPE svg [<!ENTITY a "a">]><svg/>'))).toBeUndefined()
    expect(sniffImageType(bytes('<svgx/>'))).toBeUndefined()
    expect(sniffImageType(bytes('plain text'))).toBeUndefined()
    expect(sniffImageType(bytes('ftyp'))).toBeUndefined()
    // A HEIC photo and a WAV sound, whose containers are those of AVIF and WebP.
    expect(sniffImageType(bytes([0, 0, 0, 24], 'ftypheic', [0, 0, 0, 0], 'mif1heic'))).toBeUndefined()
    expect(sniffImageType(bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt '))).toBeUndefined()
  })
})
