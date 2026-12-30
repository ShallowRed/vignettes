import type { Appearance, BarState, EditorNames, EditorStart, FrameAsk, FrameMessage, HeldText, PortOffer, StudioAnswer, StudioMessage } from '#shared/editor-frame/messages'
import type { Ref } from 'vue'
import type { Peer } from '../utils/editor-peers'
import type { DraftConnection } from './useDraftIndicator'
import { ANSWER_MS, EDITOR_FRAME_VERSION, FrameReadySchema, readFrameMessage, SILENCE_MS } from '#shared/editor-frame/messages'

/** The messages of the frame that this composable leaves to the edit page. */
export type FrameReport = Extract<FrameMessage, { type: 'published' | 'preference' | 'source-width' | 'event' | 'save' }>

interface EditorFrameOptions {
  /** The window of the frame, once the page shows it. */
  target: () => Window | null | undefined
  /** The text of the draft as the edit page knows it. */
  raw: Ref<string>
  /** The draft is shared: the frame saves each keystroke itself. */
  shared: Ref<boolean>
  /** What the editor opens with, read at each load of the frame. */
  start: () => Omit<EditorStart, keyof HeldText | 'appearance' | 'names' | 'steps' | 'shared'>
  appearance: Ref<Appearance>
  names: Ref<EditorNames>
  /** The preview shows the fragments step by step. */
  steps: Ref<boolean>
  /** Does for the frame what takes the session. */
  answer: (ask: FrameAsk) => Promise<StudioAnswer>
}

const LOOK_EVERY_MS = 1_000

/**
 * The frame of the editor for the edit page: the address it loads, the port that
 * it takes, the text it holds, and the state of its shared draft and of its bar.
 *
 * The frame draws a text that another person may have written: it is read
 * through the schemas of the messages alone, and gets the port only as the page
 * of the deck origin that this page shows. The port keeps the order of the
 * messages, so that the last text received is the last one the frame sent.
 */
export function useEditorFrame({ target, raw, shared, start, appearance, names, steps, answer }: EditorFrameOptions) {
  const { t } = useI18n()
  const { pageAddress } = useSpaceAddress()
  const { decksUrl } = useRuntimeConfig().public
  const address = useOriginSide().value === 'single' ? pageAddress('/editor-frame') : new URL('/editor-frame', decksUrl).href

  const connection = shallowRef<DraftConnection>({ status: 'connecting', arrived: false, confirmed: true })
  const peers = shallowRef<Peer[]>([])
  const stopped = shallowRef<Pick<Extract<FrameMessage, { type: 'stopped' }>, 'cause' | 'text'> | null>(null)
  const lastBar = shallowRef<BarState | null>(null)
  /** Why the frame gives no editor: it does not answer, or a deployment changed the messages. */
  const failure = ref<'silent' | 'version' | null>(null)
  /** The frame holds changes that it has not sent yet. */
  const ahead = ref(false)
  /** The texts that the server may not hold, from the loads of the frame before this one. */
  const keptTexts = ref<string[]>([])

  let port: MessagePort | undefined
  let load = ''
  let report: (message: FrameReport) => void = () => {}
  // Grows with each text that the edit page puts in the place of the one of the frame.
  let replacement = 0
  let takes = 0
  // When the frame last said something, in milliseconds.
  let lastSign = 0
  const taking = new Map<number, (fresh: boolean) => void>()

  const send = (message: StudioMessage) => port?.postMessage(message)

  // The names come from reactive lists, which a port refuses.
  const plainNames = () => ({ folders: [...names.value.folders], staleThemes: [...names.value.staleThemes] })
  let barSize = { width: 0, height: 0 }
  const sendBarSize = () => send({ type: 'bar-size', ...barSize })
  /** The frame answers no more: whoever waits for its text goes on with the last one received. */
  function giveUpTaking() {
    for (const taken of taking.values())
      taken(true)
    taking.clear()
  }

  /** Keeps a text of the frame, unless it left before the text that replaced it. */
  function hold(held: HeldText): boolean {
    if (held.replacement !== replacement)
      return false
    raw.value = held.text
    ahead.value = false
    return true
  }

  function receive({ data }: MessageEvent) {
    const message = readFrameMessage(data)
    if (!message)
      return
    lastSign = Date.now()
    if (failure.value === 'silent')
      failure.value = null
    switch (message.type) {
      case 'text':
        hold(message.held)
        break
      case 'modified':
        ahead.value ||= message.replacement === replacement
        break
      case 'taken': {
        const fresh = hold(message.held)
        taking.get(message.id)?.(fresh)
        taking.delete(message.id)
        break
      }
      case 'connection':
        connection.value = { status: message.status, arrived: message.arrived, confirmed: message.confirmed }
        break
      case 'peers':
        peers.value = message.peers
        break
      case 'stopped':
        stopped.value = message
        break
      case 'bar':
        lastBar.value = message.bar
        break
      case 'ask': {
        const asking = port
        answer(message.ask).then(reply => asking?.postMessage({ type: 'answer', id: message.id, answer: reply } satisfies StudioMessage))
        break
      }
      case 'alive':
        break
      default:
        report(message)
    }
  }

  /** Gives its port to a frame that has just loaded, for the first time or again. */
  function open(frame: Window) {
    port?.close()
    giveUpTaking()
    // The server confirms a change before it refuses it: a stopped draft gives its text itself.
    const { arrived, confirmed } = connection.value
    const lost = stopped.value ? stopped.value.text : shared.value && arrived && !confirmed ? raw.value : ''
    if (lost && !keptTexts.value.includes(lost))
      keptTexts.value.push(lost)
    connection.value = { status: 'connecting', arrived: false, confirmed: true }
    peers.value = []
    stopped.value = null
    ahead.value = false
    failure.value = null

    const channel = new MessageChannel()
    port = channel.port1
    port.onmessage = receive
    frame.postMessage({ type: 'vignettes-editor-port', version: EDITOR_FRAME_VERSION } satisfies PortOffer, new URL(address, window.location.href).origin, [channel.port2])
    const { slide, ...opening } = start()
    // An editor that loads again opens the slide it showed.
    const shown = lastBar.value ? `${lastBar.value.slide.h}/${lastBar.value.slide.v}` : slide
    lastBar.value = null
    send({ type: 'start', start: {
      ...opening,
      ...(shown !== undefined && { slide: shown }),
      shared: shared.value,
      text: raw.value,
      replacement,
      appearance: { ...appearance.value },
      names: plainNames(),
      steps: steps.value,
    } })
    sendBarSize()
  }

  function onReady({ source, origin, data }: MessageEvent) {
    const frame = target()
    if (!frame || source !== frame || origin !== new URL(address, window.location.href).origin)
      return
    const ready = FrameReadySchema.safeParse(data).data
    if (!ready || ready.load === load)
      return
    lastSign = Date.now()
    if (ready.version !== EDITOR_FRAME_VERSION) {
      failure.value = 'version'
      return
    }
    load = ready.load
    open(frame)
  }

  watch(appearance, value => send({ type: 'appearance', appearance: { ...value } }))
  watch(names, () => send({ type: 'names', names: plainNames() }))
  watch(steps, on => send({ type: 'steps', on }))

  // A frame that goes away does not close its port. A hidden tab and a computer
  // asleep slow the timers down: the wait starts again after a long gap.
  let lastLook = 0
  let timer: ReturnType<typeof setInterval> | undefined
  function look() {
    const now = Date.now()
    if (document.visibilityState !== 'visible' || now - lastLook > 3 * LOOK_EVERY_MS)
      lastSign = now
    lastLook = now
    if (failure.value || now - lastSign < SILENCE_MS)
      return
    failure.value = 'silent'
    giveUpTaking()
  }

  onMounted(() => {
    lastSign = lastLook = Date.now()
    window.addEventListener('message', onReady)
    timer = setInterval(look, LOOK_EVERY_MS)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('message', onReady)
    clearInterval(timer)
    giveUpTaking()
    port?.close()
  })

  /**
   * Brings the text of the frame here, as it is now. The last text received stays
   * when the frame is gone; a frame that is there and gives no text is an error.
   */
  async function take(until = Date.now() + ANSWER_MS): Promise<void> {
    if (!port || failure.value)
      return
    const id = ++takes
    let late: ReturnType<typeof setTimeout> | undefined
    const fresh = await new Promise<boolean>((resolve, reject) => {
      taking.set(id, resolve)
      late = setTimeout(() => {
        taking.delete(id)
        reject(new Error(t('editor.frame.silent')))
      }, Math.max(0, until - Date.now()))
      send({ type: 'take', id })
    }).finally(() => clearTimeout(late))
    // Another text took its place in the meantime: the frame may already have changed it.
    if (!fresh)
      await take(until)
  }

  return {
    address,
    /** Receives what the frame leaves to the edit page. */
    onReport: (receiver: (message: FrameReport) => void) => {
      report = receiver
    },
    connection,
    peers,
    stopped,
    failure,
    keptTexts,
    ahead: readonly(ahead),
    /** The bar of the preview, null until the editor shows and while it does not answer. */
    bar: computed(() => failure.value ? null : lastBar.value),
    take: () => take(),
    /** Puts a text in the place of the one of the frame, as a restored version. */
    replace: (text: string) => {
      raw.value = text
      ahead.value = false
      send({ type: 'replace', text, replacement: ++replacement })
    },
    toggleFollow: () => send({ type: 'toggle-follow' }),
    setBarSize: (size: { width: number, height: number }) => {
      barSize = size
      sendBarSize()
    },
    /** Starts the wait again, for a frame that the page has just asked to load. */
    waitAgain: () => {
      lastSign = Date.now()
      failure.value = null
    },
  }
}
