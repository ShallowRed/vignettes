import type { TransactionSpec } from '@codemirror/state'
import type { ViewUpdate } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { PLACEHOLDER_IMAGE } from '@vignettes/core/deck'
import { sniffImageType } from '@vignettes/core/media'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { imageUploadFailure } from '../../layers/studio/src/utils/image-upload-failure'
import { useImageInput } from '../../packages/editor/src/composables/useImageInput'
import { imageDirectiveInsertion, insertSlideBreak, insertSlideTemplate } from '../../packages/editor/src/utils/editor-commands'
import { deckLanguage } from '../../packages/editor/src/utils/editor-markdown'
import { deckStructure } from '../../packages/editor/src/utils/editor-slides'

const structure = [deckLanguage(), deckStructure((key: string) => key)]

function insertAt(doc: string, at: number) {
  const state = EditorState.create({ doc, extensions: structure })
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
    const view = (readOnly: boolean, isConnected: boolean) => ({ state: EditorState.create({ extensions: [structure, EditorState.readOnly.of(readOnly)] }), dom: { isConnected }, focus() {} }) as unknown as EditorView
    await insertImages(view(false, false), [{ name: 'closed.png' } as File], 'toolbar')
    await insertImages(view(true, true), [{ name: 'read-only.png' } as File], 'toolbar')
    expect(add.mock.calls.map(([notice]) => notice.title)).toEqual(['read-only.png'])
    vi.unstubAllGlobals()
  })
})

describe('an image brought into a slide', () => {
  const doc = `## Un\n\n:layout{media="right" src="${PLACEHOLDER_IMAGE}"}\n\nTexte\n\n`
  const own = doc.replace(PLACEHOLDER_IMAGE, '/media/own.png')
  const images = (...names: string[]) => names.map(name => ({ name, type: 'image/png' })) as File[]

  const written = (at: number, insert: string): TransactionSpec => ({ changes: { from: at, insert }, selection: { anchor: at + insert.length } })
  const typing = (at: number, insert: string) => (view: EditorView) => view.dispatch(written(at, insert))
  const type = (insert: string) => (view: EditorView) => view.dispatch(view.state.replaceSelection(insert))
  const erase = (view: EditorView) => view.dispatch({ changes: { from: view.state.selection.main.head - 1, to: view.state.selection.main.head } })
  const goTo = (anchor: number) => (view: EditorView) => view.dispatch({ selection: { anchor } })
  const select = (anchor: number, head: number) => (view: EditorView) => view.dispatch({ selection: { anchor, head } })

  /** An editor without a page, in which `meanwhile` happens while the host keeps an image. */
  function editor(doc: string, anchor = doc.length, meanwhile: (view: EditorView) => void = () => {}, isolateUndo?: () => void) {
    const shown = {
      state: EditorState.create({ doc }),
      dom: { isConnected: true },
      /** Whether the last change brings the caret on screen. */
      scrolled: false,
      dispatch(change: Transaction | TransactionSpec) {
        const { state, changes, selection, scrollIntoView } = change instanceof Transaction ? change : shown.state.update(change)
        shown.state = state
        shown.scrolled = scrollIntoView
        for (const listener of state.facet(EditorView.updateListener))
          listener({ changes, selectionSet: Boolean(selection) } as ViewUpdate)
      },
      focus: vi.fn(),
      posAtCoords: () => doc.indexOf('Texte') + 'Texte'.length,
    }
    const view = shown as unknown as EditorView
    const { inputHandlers, insertImages } = useImageInput({
      writable: ref(true),
      keep: async (file) => {
        meanwhile(view)
        return `/media/${file.name}`
      },
      refused: () => ({ title: '' }),
      notInserted: () => undefined,
      isolateUndo,
    })
    shown.state = EditorState.create({ doc, selection: { anchor }, extensions: [structure, history(), inputHandlers] })
    return { state: () => shown.state, text: () => shown.state.doc.toString(), scrolled: () => shown.scrolled, view, insertImages }
  }

  beforeEach(() => vi.stubGlobal('useToast', () => ({ add: vi.fn() })))
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('takes the place of its placeholder image, and the next one goes in at the caret', async () => {
    const { view, text, insertImages } = editor(doc)
    await insertImages(view, images('a.png', 'b.png'), 'toolbar')
    expect(text()).toBe('## Un\n\n:layout{media="right" src="/media/a.png"}\n\nTexte\n\n::Image{src="/media/b.png" alt=""}\n::\n')
  })

  it('takes the place of the image the caret is on, and the next one goes in under its line', async () => {
    for (const place of [':layout', 'src', '\n\nTexte']) {
      const { view, text, insertImages } = editor(own, own.indexOf(place))
      await insertImages(view, images('a.png', 'b.png'), 'toolbar')
      expect(text()).toBe('## Un\n\n:layout{media="right" src="/media/a.png"}\n\n::Image{src="/media/b.png" alt=""}\n::\n\n\nTexte\n\n')
    }
  })

  it('takes the place of the image the caret is on, though the person writes above or under its line meanwhile', async () => {
    const line = own.indexOf(':layout')
    for (const [at, words] of [[line, 'Avant\n\n'], [own.indexOf('\n', line), '\n\nAprès']] as const) {
      const { view, text, insertImages } = editor(own, at, typing(at, words))
      await insertImages(view, images('a.png'), 'paste')
      expect(text()).toBe(`${own.slice(0, at)}${words}${own.slice(at)}`.replace('/media/own.png', '/media/a.png'))
    }
  })

  it('comes before the next one from any place of a line, and of the header', async () => {
    const deck = '---\ntitle: T\n---\n\nTexte\n'
    for (const at of [deck.indexOf('title'), deck.indexOf('Texte'), deck.indexOf('xte')]) {
      const { view, text, insertImages } = editor(deck, at)
      await insertImages(view, images('a.png', 'b.png'), 'paste')
      expect(text().match(/\w\.png/g)).toEqual(['a.png', 'b.png'])
    }
  })

  it('goes to the slide of its gesture, though the person went to another one meanwhile, whose image stays', async () => {
    const deck = `${doc}---\n\n${own}`
    const second = deck.indexOf(':layout', doc.length)
    const first = editor(deck, doc.length - 1, goTo(second))
    await first.insertImages(first.view, images('a.png'), 'paste')
    expect(first.text()).toBe(deck.replace(PLACEHOLDER_IMAGE, '/media/a.png'))
    expect(first.text().slice(first.state().selection.main.head)).toBe(deck.slice(second))

    const other = editor(deck, second, goTo(doc.length - 1))
    await other.insertImages(other.view, images('a.png'), 'toolbar')
    expect(other.text()).toBe(deck.replace('/media/own.png', '/media/a.png'))
  })

  it('stays in the slide of its gesture, under its text, though the person opens the next one there meanwhile', async () => {
    const image = '\n\n::Image{src="/media/a.png" alt=""}\n::'
    const byHeadings = `---\nparser: heading\n---\n\n${own}`
    for (const [deck, expected] of [
      [doc, doc.replace(PLACEHOLDER_IMAGE, '/media/a.png').trimEnd()],
      [own, `${own.trimEnd()}${image}`],
      [byHeadings, `${byHeadings.trimEnd()}${image}`],
    ] as const) {
      const end = deck.indexOf('Texte') + 'Texte'.length
      for (const at of [end, end + 1, deck.length]) {
        for (const open of [insertSlideBreak, typing(at, '\n\n---\n'), typing(at, '\n\n---\n\n## Deux')]) {
          const { view, text, insertImages } = editor(deck, at, open)
          await insertImages(view, images('a.png'), 'paste')
          expect(text().slice(0, text().lastIndexOf('---')).trimEnd()).toBe(expected)
        }
      }
    }
    for (const [deck, words] of [['Texte', ' de juin\n\n---\n\n### Deux'], ['---\ntitle: T\n---\n\n', '### Un\n\nTexte\n\n---\n\n### Deux']] as const) {
      const { view, text, insertImages } = editor(deck, undefined, typing(deck.length, words))
      await insertImages(view, images('a.png'), 'paste')
      expect(text()).toBe(`${deck}${words}`.replace('\n\n---\n\n###', `${image}\n\n\n---\n\n###`))
    }
  })

  it('stays in the slide of its gesture, though the person opens several empty slides under it meanwhile', async () => {
    for (const count of [1, 2, 3]) {
      const { view, text, insertImages } = editor('# A', undefined, view => Array.from({ length: count }, () => insertSlideBreak(view)))
      await insertImages(view, images('a.png'), 'paste')
      expect(text().split('---')).toHaveLength(count + 1)
      expect(text().split('---')[0]).toContain('a.png')
    }
  })

  it('goes under the component that the person writes there meanwhile, whose YAML head opens no slide', async () => {
    const written = '::Chart\n---\ntype: bar\n---\n::\n'
    const { view, text, insertImages } = editor('Texte\n\n', undefined, typing(7, written))
    await insertImages(view, images('a.png'), 'paste')
    expect(text()).toBe(`Texte\n\n${written}::Image{src="/media/a.png" alt=""}\n::\n`)
  })

  it('comes after the image of an earlier gesture at the same place, and the caret after both', async () => {
    const { view, state, text, insertImages } = editor('Texte\n')
    await Promise.all(['a.png', 'b.png'].map(name => insertImages(view, images(name), 'paste')))
    expect(text()).toBe('Texte\n\n::Image{src="/media/a.png" alt=""}\n::\n::Image{src="/media/b.png" alt=""}\n::\n')
    expect(state().selection.main.head).toBe(text().length)
  })

  it('is undone alone, in the history of the editor and in the one its host shares', async () => {
    const isolateUndo = vi.fn()
    const { view, text, insertImages } = editor('Texte\n', undefined, typing('Texte\n'.length, 'Suite'), isolateUndo)
    await insertImages(view, images('a.png'), 'paste')
    typing(text().indexOf('Suite') + 'Suite'.length, ' et fin')(view)
    undo(view)
    expect(text()).toBe('Texte\nSuite\n\n::Image{src="/media/a.png" alt=""}\n::\n')
    undo(view)
    expect(text()).toBe('Texte\nSuite')
    expect(isolateUndo).toHaveBeenCalledTimes(2)
  })

  it('leaves the caret in the words the person goes on writing, and comes under those typed at its place', async () => {
    const text = '# Bilan\n\nTexte\n'
    const above = editor(text, text.length, typing('# Bilan'.length, ' de juin'))
    await above.insertImages(above.view, images('a.png'), 'paste')
    expect(above.text()).toBe('# Bilan de juin\n\nTexte\n\n::Image{src="/media/a.png" alt=""}\n::\n')
    expect(above.state().selection.main.head).toBe('# Bilan de juin'.length)

    const here = editor(text, text.length, typing(text.length, 'Suite'))
    await here.insertImages(here.view, images('a.png'), 'paste')
    expect(here.text()).toBe('# Bilan\n\nTexte\nSuite\n\n::Image{src="/media/a.png" alt=""}\n::\n')
    expect(here.text().slice(0, here.state().selection.main.head)).toBe('# Bilan\n\nTexte\nSuite')
  })

  const A = '::Image{src="/media/a.png" alt=""}\n::'
  const B = A.replace('a.png', 'b.png')
  it.each<[string, string, ((view: EditorView) => void)[][], string]>([
    ['opens a line in a sentence', 'Une |phrase', [[type('\n')]], `Une \n\n${A}\n\nFin phrase`],
    ['opens two lines under a text', 'Texte|', [[type('\n'), type('\n')]], `Texte\n\n${A}\nFin `],
    ['erases the word typed there', 'Texte\n\n|', [[type('a'), erase]], `Texte\n\n${A}\nFin `],
    ['types a word there, then goes back before it', 'Texte\n\n|', [[type('Suite'), goTo(7)]], `Texte\n\nFin Suite\n\n${A}\n`],
    ['clicks elsewhere and comes back', 'Texte\n\n|', [[goTo(0), goTo(7)]], `Texte\n\n${A}\nFin `],
    ['waits while another one writes above', 'Texte|', [[view => view.dispatch({ changes: { from: 0, insert: 'Avant\n\n' } })]], `Avant\n\nTexte\n\n${A}\nFin `],
    ['selects the word before it', 'Texte|', [[select(0, 5)]], `Fin \n\n${A}\n`],
    ['writes a paragraph under the first image, before the second', 'Texte|', [[], [type('Suite'), type('\n\n')]], `Texte\n\n${A}\nSuite\n\n${B}\nFin `],
    ['has the caret before the heading that opens the slide', '---\nparser: heading\n---\n\n## Un\n\n|## Deux', [[]], `---\nparser: heading\n---\n\n## Un\n\n## Deux\n\n${A}\nFin `],
  ])('stays whole, in its slide, when the person %s, then goes on writing', async (_gesture, marked, uploads, expected) => {
    const during = [...uploads]
    const { view, text, insertImages } = editor(marked.replace('|', ''), marked.indexOf('|'), view => during.shift()!.forEach(step => step(view)))
    await insertImages(view, images(...['a.png', 'b.png'].slice(0, uploads.length)), 'paste')
    type('Fin ')(view)
    expect(text()).toBe(expected)
  })

  it.each([['forwards', 2, 7], ['backwards', 7, 2]])('goes under the words selected %s at the gesture, which stay, or under those that replace them meanwhile, in their slide', async (_way, anchor, head) => {
    const kept = editor('# Texte\n', 0)
    select(anchor, head)(kept.view)
    await kept.insertImages(kept.view, images('a.png'), 'paste')
    type('Fin')(kept.view)
    expect(kept.text()).toBe(`# Texte\n\n${A}\nFin\n`)

    const replaced = editor('# Texte\n', 0, view => [type('B'), type('ilan')].forEach(step => step(view)))
    select(anchor, head)(replaced.view)
    await replaced.insertImages(replaced.view, images('a.png'), 'paste')
    type(' fini')(replaced.view)
    expect(replaced.text()).toBe(`# Bilan fini\n\n${A}\n\n`)

    const pasted = editor('# Texte\n', 0, type('Bilan'))
    select(anchor, head)(pasted.view)
    await pasted.insertImages(pasted.view, images('a.png'), 'paste')
    type(' fini')(pasted.view)
    expect(pasted.text()).toBe(`# Bilan fini\n\n${A}\n\n`)

    const opened = editor('# Texte', 0, view => [type('\n'), insertSlideBreak, type('Suite')].forEach(step => step(view)))
    select(anchor, head)(opened.view)
    await opened.insertImages(opened.view, images('a.png'), 'paste')
    expect(opened.text()).toBe(`# \n\n${A}\n\n\n---\n\nSuite\n`)
  })

  it.each([
    ['a line by a triple click, though the next heading touches it', '---\nparser: heading\n---\n\n## Un\n|Texte\n|## Deux\n', `---\nparser: heading\n---\n\n## Un\nTexte\n\n${A}\nFin\n## Deux\n`],
    ['several slides', '|# Un\n\n---\n\n# Deux|', `# Un\n\n---\n\n# Deux\n\n${A}\nFin`],
  ])('goes in the slide where the selected text ends: %s', async (_selected, marked, expected) => {
    const { view, text, insertImages } = editor(marked.replaceAll('|', ''))
    select(marked.indexOf('|'), marked.lastIndexOf('|') - 1)(view)
    await insertImages(view, images('a.png'), 'paste')
    type('Fin')(view)
    expect(text()).toBe(expected)
  })

  it('comes on screen with the caret, and leaves the text where the person went on writing', async () => {
    const waiting = editor('Texte\n')
    await waiting.insertImages(waiting.view, images('a.png'), 'toolbar')
    expect(waiting.scrolled()).toBe(true)
    const away = editor('Texte\n', undefined, typing(0, 'Un '))
    await away.insertImages(away.view, images('a.png'), 'toolbar')
    expect(away.scrolled()).toBe(false)
  })

  it('leaves the title of a new slide selected, for the words that replace it', async () => {
    const { view, text, insertImages } = editor('# A')
    // eslint-disable-next-line no-template-curly-in-string -- the snippet placeholder syntax
    insertSlideTemplate(view, '---\n\n### ${Titre}\n\n${Texte}')
    await insertImages(view, images('a.png'), 'paste')
    type('Bilan')(view)
    expect(text()).toBe(`# A\n\n---\n\n### Bilan\n\n${A}\n\n\nTexte`)
  })

  it('gives the focus to the text at the gesture, and not when each image arrives', async () => {
    const { view, insertImages } = editor('Texte\n', undefined, () => expect(view.focus).toHaveBeenCalledTimes(1))
    await insertImages(view, images('a.png', 'b.png'), 'toolbar')
    expect(view.focus).toHaveBeenCalledTimes(1)
  })

  it('goes in at the point of a drop in the text, and leaves the placeholder image', async () => {
    const handlers = vi.spyOn(EditorView, 'domEventHandlers')
    const { view, text } = editor(doc)
    const event = { dataTransfer: { files: images('a.png') }, preventDefault() {} } as unknown as DragEvent
    const { drop } = handlers.mock.calls[0]![0] as { drop: (event: DragEvent, view: EditorView) => boolean }
    drop(event, view)
    await vi.waitFor(() => expect(text()).toContain('/media/a.png'))
    expect(text()).toBe(`## Un\n\n:layout{media="right" src="${PLACEHOLDER_IMAGE}"}\n\nTexte\n\n::Image{src="/media/a.png" alt=""}\n::\n\n\n`)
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

  it('gives the limit of the space, in the units of the language', () => {
    const past = (limit: number) => ({ data: { statusMessage: 'Server text', data: { reason: 'space-full', limit } } })
    expect(imageUploadFailure(past(200 * 1024 ** 2), file, t, 'fr').description).toMatch(/^editor\.imageUpload\.spaceFull \{"limit":"200\sMo"\}$/)
    expect(imageUploadFailure(past(1024 ** 3), file, t, 'en').description).toBe('editor.imageUpload.spaceFull {"limit":"1 GB"}')
  })

  it('says that the images of deleted decks still take room', () => {
    expect(imageUploadFailure(refused('space-storage-full'), file, t, 'fr').description).toBe('editor.imageUpload.spaceStorageFull {}')
  })

  it('gives the status of an answer that holds no message, such as the page of a proxy over HTTP/2', () => {
    expect(imageUploadFailure({ statusCode: 413, statusMessage: '', data: '<h1>413</h1>' }, file, t, 'en').description).toBe('editor.imageUpload.unreadable {"status":413}')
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
