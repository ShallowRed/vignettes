import type { PresentationReading } from '@vignettes/nuxt/presentation-data'
import type { H3Event } from 'h3'
import type { Actor } from './actor'
import type { PublicationProblem, ReadingAnswer, ReadingQueue, ReadingRequest, ReadingResults, ReadingThread } from './reading-queue'
import { join } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { PROBLEM_CODES, TOO_HEAVY_DECK } from '@vignettes/core/deck'
import { deckFormat } from '../reading/deck-format'
import { servedText } from '../reading/served-text'
import { getDeckActor } from './actor'
import { isContentToken } from './content-token'
import { BrokenDeckError, createReadingQueue, DeckTooHeavyError, ReadingLateError, TooManyReadingsError } from './reading-queue'

/**
 * The readings of the decks, in a thread of the server (docs/decisions/0036).
 * This module alone opens the thread: a text that takes seconds to read, or
 * more memory than the thread has, stops the thread and the server goes on.
 */

const MEMORY = { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16 }

/** The thread built beside the server by layers/studio/build/reading-thread.ts. */
function threadFile(): URL {
  return pathToFileURL(join(process.cwd(), '.output/server/reading-thread/thread.mjs'))
}

/** Opens a reading thread, by default the one built beside the server. */
export function openThread(file: URL = threadFile()): Promise<ReadingThread> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(file, { resourceLimits: MEMORY })
    worker.unref()
    worker.once('error', reject)
    worker.once('message', ({ format, heapLimit }: { format: string, heapLimit: number }) => {
      worker.off('error', reject)
      if (format !== deckFormat())
        console.error('[reading] the thread and the server register other components: a deck loses those the thread lacks')
      if (heapLimit > 2 * MEMORY.maxOldGenerationSizeMb * 2 ** 20)
        console.error(`[reading] the thread may take ${Math.round(heapLimit / 2 ** 20)} MB: remove --max-old-space-size from NODE_OPTIONS, which lifts its limit`)
      resolve(worker as ReadingThread)
    })
  })
}

/** A thread that reads in the process that asks. */
function threadInProcess(answerTo: (request: ReadingRequest) => Promise<ReadingAnswer>): ReadingThread {
  let onMessage: (answer: ReadingAnswer) => void = () => {}
  return {
    postMessage: request => void answerTo(request).then(answer => onMessage(answer)),
    terminate: () => {},
    on: (event: string, listener: any) => {
      if (event === 'message')
        onMessage = listener
    },
  }
}

let queue: ReadingQueue | undefined

function readings(): ReadingQueue {
  return queue ??= createReadingQueue(openThread)
}

/** Reads the decks in this process from now on: development and the tests have no built thread. */
export function readInProcess(answerTo: (request: ReadingRequest) => Promise<ReadingAnswer>): void {
  queue = createReadingQueue(async () => threadInProcess(answerTo))
}

/** Opens the thread before the first visit. */
export async function startDeckReading(): Promise<void> {
  await readings().open()
}

/** The answer of a page to a text that the thread did not read. */
function pageError(event: H3Event, error: unknown) {
  if (error instanceof DeckTooHeavyError)
    return createError({ statusCode: 422, statusMessage: 'The deck is too heavy to draw', data: { reason: TOO_HEAVY_DECK } })
  if (error instanceof BrokenDeckError) {
    console.warn(`[reading] a deck cannot be read: ${error.message}`)
    return createError({ statusCode: 422, statusMessage: 'The deck holds an error that stops its reading' })
  }
  return queueError(event, error)
}

/** The answer to a reading that the thread did not take or did not end. */
function queueError(event: H3Event, error: unknown) {
  if (error instanceof TooManyReadingsError)
    return createError({ statusCode: 429, statusMessage: error.message })
  if (!(error instanceof ReadingLateError))
    console.error(`[reading] the thread stopped: ${(error as Error).message}`)
  setResponseHeader(event, 'Retry-After', 10)
  return createError({ statusCode: 503, statusMessage: 'The server has other decks to read first' })
}

/** A signal aborted when the reader of the request leaves. */
function readerOf(event: H3Event): { signal: AbortSignal, end: () => void } {
  const left = new AbortController()
  const { res } = event.node
  const onClose = () => left.abort()
  res.once('close', onClose)
  // The reader may have left while the route read the text.
  if (res.closed)
    left.abort()
  return { signal: left.signal, end: () => res.off('close', onClose) }
}

/** The account a reading counts for. The content token is one, without a limit of time. */
function accountOf(actor: Actor): { account: string, unlimited: boolean } {
  return { account: String(actor.id ?? actor.login), unlimited: isContentToken(actor) }
}

/** Reads the deck of a page: its published version, or the draft an account previews. */
export async function readPage(event: H3Event, raw: string, { slug, draft }: { slug: string, draft: boolean }): Promise<PresentationReading> {
  const { signal, end } = readerOf(event)
  try {
    const options = draft ? { for: 'account' as const, ...accountOf(await getDeckActor(event, slug)) } : { for: 'page' as const }
    return (await readings().read('present', raw, { ...options, signal })).reading
  }
  catch (error) {
    throw pageError(event, error)
  }
  finally {
    end()
  }
}

/** The errors that block the publication of a text, the one of a text too heavy to draw included. */
export async function checkForPublication(event: H3Event, raw: string, actor: Actor, withinMs?: number): Promise<{ problems: PublicationProblem[], published: () => void }> {
  const { signal, end } = readerOf(event)
  try {
    const { problems, present } = await readings().read('check', raw, { for: 'account', ...accountOf(actor), signal, withinMs })
    return { problems, published: () => present && readings().keep(servedText(raw), present) }
  }
  catch (error) {
    if (error instanceof DeckTooHeavyError)
      return { problems: [{ code: TOO_HEAVY_DECK, line: 1, column: 0 }], published: () => {} }
    // `checkDeck` places the errors it knows: this one has no place.
    if (error instanceof BrokenDeckError) {
      console.warn(`[reading] a publication refused: ${error.message}`)
      return { problems: [{ code: PROBLEM_CODES.malformed, line: 1, column: 0 }], published: () => {} }
    }
    throw queueError(event, error)
  }
  finally {
    end()
  }
}

/** The outline of a published version, read after the pages and the accounts. */
export function readOutline(raw: string): Promise<ReadingResults['outline']> {
  return readings().read('outline', raw, { for: 'catalog' })
}
