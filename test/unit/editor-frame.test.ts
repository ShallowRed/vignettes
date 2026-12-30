import type { FrameMessage, StudioMessage } from '#shared/editor-frame/messages'
import { ANSWER_MS, EDITOR_FRAME_VERSION, SILENCE_MS } from '#shared/editor-frame/messages'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, readonly, ref, shallowRef, watch } from 'vue'

const DECKS = 'https://decks.test'

let listeners: ((event: unknown) => void)[] = []
const leave: (() => void)[] = []
for (const [name, value] of Object.entries({
  ref,
  shallowRef,
  computed,
  readonly,
  watch,
  onMounted: (run: () => void) => run(),
  onBeforeUnmount: (run: () => void) => leave.push(run),
  useI18n: () => ({ t: (key: string) => key }),
  useSpaceAddress: () => ({ pageAddress: (path: string) => path }),
  useRuntimeConfig: () => ({ public: { decksUrl: DECKS } }),
  useOriginSide: () => ref('studio'),
  window: {
    location: { href: 'https://studio.test/edit/bilan' },
    addEventListener: (name: string, listener: (event: unknown) => void) => name === 'message' && listeners.push(listener),
    removeEventListener: () => {},
  },
  document: { visibilityState: 'visible' },
})) {
  vi.stubGlobal(name, value)
}
const { useEditorFrame } = await import('../../layers/studio/src/composables/useEditorFrame')
const { useFrameText } = await import('../../layers/studio/src/composables/useFrameText')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  for (const run of leave.splice(0))
    run()
  listeners = []
  vi.useRealTimers()
})

const delivered = () => new Promise(resolve => setImmediate(() => setImmediate(resolve)))

/** An edit page and the frame it shows, whose messages the test writes. */
function editPage({ shared = true } = {}) {
  const offers: MessagePort[] = []
  const frame = { postMessage: vi.fn((_: unknown, _origin: string, [port]: MessagePort[]) => offers.push(port!)) }
  const raw = ref('one')
  const editor = useEditorFrame({
    target: () => frame as unknown as Window,
    raw,
    shared: ref(shared),
    start: () => ({ slug: 'bilan', space: 1, writable: true, preferences: { wrap: true, outline: false, thumbnails: false, width: 50 }, editOnSlide: false, person: { name: 'Ana' } }),
    appearance: ref({ locale: 'fr', dark: false, uiTheme: 'vignettes' }),
    names: ref({ folders: [], staleThemes: [] }),
    steps: ref(false),
    answer: async () => ({ kind: 'refused', again: false }),
  })
  const ready = (event: { source?: unknown, origin?: string, version?: number, load?: string } = {}) => {
    const { source = frame, origin = DECKS, version = EDITOR_FRAME_VERSION, load = 'first' } = event
    for (const listener of listeners)
      listener({ source, origin, data: { type: 'vignettes-editor-ready', version, load } })
  }
  /** Loads the frame, and gives what it receives and how it speaks. */
  const open = (load: string) => {
    ready({ load })
    const port = offers.at(-1)!
    const received: StudioMessage[] = []
    port.onmessage = ({ data }) => received.push(data)
    leave.push(() => port.close())
    return { received, say: async (message: FrameMessage) => {
      port.postMessage(message)
      await delivered()
    } }
  }
  return { frame, raw, editor, ready, open }
}

describe('the frame of the editor, on the edit page', () => {
  it('gives its port to the window of the frame alone, on the deck origin, once per load', () => {
    const { frame, ready } = editPage()
    ready({ source: {} })
    ready({ origin: 'https://elsewhere.test' })
    expect(frame.postMessage).not.toHaveBeenCalled()
    ready()
    ready()
    expect(frame.postMessage).toHaveBeenCalledOnce()
    expect(frame.postMessage.mock.calls[0]![1]).toBe(DECKS)
  })

  it('says that a frame of another version needs the page to load again', () => {
    const { frame, ready, editor } = editPage()
    ready({ version: EDITOR_FRAME_VERSION + 1 })
    expect(editor.failure.value).toBe('version')
    expect(frame.postMessage).not.toHaveBeenCalled()
  })

  it('leaves out a text that left the frame before the one that replaced it', async () => {
    const { editor, raw, open } = editPage({ shared: false })
    const { received, say } = open('first')
    await say({ type: 'text', held: { text: 'two', replacement: 0 } })
    expect(raw.value).toBe('two')
    editor.replace('restored')
    await say({ type: 'modified', replacement: 0 })
    await say({ type: 'text', held: { text: 'three', replacement: 0 } })
    expect([raw.value, editor.ahead.value]).toEqual(['restored', false])
    expect(received.at(-1)).toEqual({ type: 'replace', text: 'restored', replacement: 1 })
    await say({ type: 'modified', replacement: 1 })
    expect(editor.ahead.value).toBe(true)
    await say({ type: 'text', held: { text: 'restored, then changed', replacement: 1 } })
    expect([raw.value, editor.ahead.value]).toEqual(['restored, then changed', false])
  })

  it('asks for the text again when another one replaced it in the meantime', async () => {
    const { editor, raw, open } = editPage({ shared: false })
    const { received, say } = open('first')
    const taken = editor.take()
    editor.replace('restored')
    await say({ type: 'taken', id: 1, held: { text: 'late', replacement: 0 } })
    expect(raw.value).toBe('restored')
    expect(received.filter(({ type }) => type === 'take')).toHaveLength(2)
    await say({ type: 'taken', id: 2, held: { text: 'restored, then changed', replacement: 1 } })
    await taken
    expect(raw.value).toBe('restored, then changed')
  })

  it('goes on with the last text received once the frame is silent, and takes the frame back at its next message', async () => {
    const { editor, raw, open } = editPage({ shared: false })
    const { say } = open('first')
    await say({ type: 'text', held: { text: 'two', replacement: 0 } })
    const taken = editor.take()
    vi.advanceTimersByTime(SILENCE_MS + 1_000)
    await taken
    expect([raw.value, editor.failure.value]).toEqual(['two', 'silent'])
    await say({ type: 'taken', id: 1, held: { text: 'three', replacement: 0 } })
    expect([raw.value, editor.failure.value]).toEqual(['three', null])
  })

  it('does not count the time of a hidden tab as a silence', () => {
    const { editor, open } = editPage()
    open('first')
    document.visibilityState = 'hidden'
    vi.advanceTimersByTime(4 * SILENCE_MS)
    document.visibilityState = 'visible'
    vi.advanceTimersByTime(SILENCE_MS - 1_000)
    expect(editor.failure.value).toBeNull()
  })

  it('keeps the text of a frame that loads again before the server confirmed it, and no other', async () => {
    const { editor, open } = editPage()
    const first = open('first')
    await first.say({ type: 'connection', status: 'connected', arrived: true, confirmed: true })
    const second = open('second')
    expect(editor.keptTexts.value).toEqual([])
    await second.say({ type: 'connection', status: 'disconnected', arrived: true, confirmed: false })
    await second.say({ type: 'text', held: { text: 'offline', replacement: 0 } })
    const third = open('third')
    expect(editor.keptTexts.value).toEqual(['offline'])
    await third.say({ type: 'text', held: { text: 'offline again', replacement: 0 } })
    await third.say({ type: 'connection', status: 'disconnected', arrived: true, confirmed: false })
    open('fourth')
    expect(editor.keptTexts.value).toEqual(['offline', 'offline again'])
  })

  it('keeps the text of a stopped draft, which the server confirmed before it refused it', async () => {
    const { editor, open } = editPage()
    const { say } = open('first')
    await say({ type: 'connection', status: 'connected', arrived: true, confirmed: true })
    await say({ type: 'stopped', cause: 'tooLong', text: 'too long' })
    open('second')
    expect([editor.stopped.value, editor.keptTexts.value]).toEqual([null, ['too long']])
  })

  it('fails when the frame is there and gives no text', async () => {
    const { editor, open } = editPage({ shared: false })
    const { say } = open('first')
    const taken = expect(editor.take()).rejects.toThrow('editor.frame.silent')
    for (let waited = 0; waited < ANSWER_MS; waited += 5_000) {
      await say({ type: 'alive' })
      vi.advanceTimersByTime(5_000)
    }
    await taken
  })
})

describe('the text of the frame', () => {
  function writing() {
    const text = ref('one')
    const send = vi.fn<(message: FrameMessage) => void>()
    const frameText = useFrameText(text, send, 0)
    return { text, frameText, sent: () => send.mock.calls.map(([message]) => message.type === 'text' ? message.held : message.type) }
  }

  it('tells the first change at once, then the text at the pause', () => {
    const { text, sent } = writing()
    text.value = 'one, t'
    text.value = 'one, two'
    expect(sent()).toEqual(['modified'])
    vi.advanceTimersByTime(300)
    expect(sent()).toEqual(['modified', { text: 'one, two', replacement: 0 }])
  })

  it('gives the text every two seconds to a person who writes without a pause', () => {
    const { text, sent } = writing()
    for (let key = 1; key <= 11; key++) {
      text.value = `${key}`
      vi.advanceTimersByTime(200)
    }
    expect(sent()).toEqual(['modified', { text: '10', replacement: 0 }, 'modified'])
  })

  it('sends nothing for the text that the edit page puts in its place, and numbers the changes that follow', () => {
    const { text, frameText, sent } = writing()
    text.value = 'two'
    frameText.replace('restored', 3)
    vi.advanceTimersByTime(3_000)
    expect([text.value, sent()]).toEqual(['restored', ['modified']])
    text.value = 'restored, then changed'
    frameText.take(5)
    vi.advanceTimersByTime(3_000)
    expect(sent()).toEqual(['modified', 'modified', 'taken'])
  })
})
