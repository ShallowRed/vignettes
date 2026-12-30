import type { EditorStart, FrameAsk, FrameMessage, FrameReady, StudioAnswer, StudioMessage } from '#shared/editor-frame/messages'
import { ALIVE_EVERY_MS, ANSWER_MS, EDITOR_FRAME_VERSION, PortOfferSchema, readStudioMessage } from '#shared/editor-frame/messages'

/** A request that the edit page refused, or left without an answer. */
export class AskRefusal extends Error {
  constructor(readonly refusal: Omit<Extract<StudioAnswer, { kind: 'refused' }>, 'kind'>) {
    super('the edit page refused a request of the editor')
  }
}

type AnswerOf<Kind extends FrameAsk['kind']> = Extract<StudioAnswer, { kind: Kind }>
type StudioOrder = Exclude<StudioMessage, { type: 'start' | 'answer' }>

/** How the frame of the editor speaks to the edit page. */
export interface StudioPort {
  send: (message: FrameMessage) => void
  /** Asks for something that takes the session; throws an `AskRefusal`. */
  ask: <Ask extends FrameAsk>(ask: Ask) => Promise<AnswerOf<Ask['kind']>>
  /** Receives the messages that follow the start. */
  onMessage: (listener: (message: StudioOrder) => void) => void
}

const READY_EVERY_MS = 250

/**
 * The end of the port on the side of the frame. The frame says that it is ready
 * to the studio alone, until the edit page, which may start after it, gives its
 * port. `start` holds what the editor opens with, and `port` speaks from then on.
 */
export function useStudioPort() {
  const studioOrigin = useStudioOrigin()
  const start = shallowRef<EditorStart>()
  let channel: MessagePort | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let listener: (message: StudioOrder) => void = () => {}
  let asked = 0
  const waiting = new Map<number, { answered: (answer: StudioAnswer) => void }>()

  const send = (message: FrameMessage) => channel?.postMessage(message)

  function ask<Ask extends FrameAsk>(ask: Ask): Promise<AnswerOf<Ask['kind']>> {
    const id = ++asked
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => {
        waiting.delete(id)
        reject(new AskRefusal({ again: true }))
      }, ANSWER_MS)
      waiting.set(id, { answered: (answer) => {
        clearTimeout(late)
        waiting.delete(id)
        if (answer.kind === ask.kind)
          resolve(answer as AnswerOf<Ask['kind']>)
        else
          reject(new AskRefusal(answer.kind === 'refused' ? answer : { again: false }))
      } })
      send({ type: 'ask', id, ask })
    })
  }

  function receive({ data }: MessageEvent) {
    const message = readStudioMessage(data)
    if (message?.type === 'start')
      start.value ??= message.start
    else if (message?.type === 'answer')
      waiting.get(message.id)?.answered(message.answer)
    else if (message)
      listener(message)
  }

  function takePort({ source, origin, data, ports }: MessageEvent) {
    if (channel || source !== window.parent || origin !== (studioOrigin.value ?? window.location.origin) || !PortOfferSchema.safeParse(data).success || !ports[0])
      return
    clearInterval(timer)
    channel = ports[0]
    channel.onmessage = receive
    timer = setInterval(send, ALIVE_EVERY_MS, { type: 'alive' })
    send({ type: 'alive' })
  }

  onMounted(() => {
    if (window.parent === window)
      return
    window.addEventListener('message', takePort)
    const ready: FrameReady = { type: 'vignettes-editor-ready', version: EDITOR_FRAME_VERSION, load: crypto.randomUUID() }
    const call = () => window.parent.postMessage(ready, studioOrigin.value ?? window.location.origin)
    call()
    timer = setInterval(call, READY_EVERY_MS)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('message', takePort)
    clearInterval(timer)
    channel?.close()
  })

  const port: StudioPort = {
    send,
    ask,
    onMessage: (receiver) => {
      listener = receiver
    },
  }
  return { start, port }
}
