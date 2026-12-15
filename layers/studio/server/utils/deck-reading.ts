import type { PresentationReading } from '@vignettes/nuxt/presentation-data'
import type { H3Event } from 'h3'
import type { ReadingQueue, ReadingThread } from './reading-queue'
import { join } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { TOO_HEAVY_DECK } from '@vignettes/nuxt/presentation-data'
import { deckFormat } from '../reading/deck-format'
import { getDeckActor } from './actor'
import { createReadingQueue, DeckTooHeavyError, ReadingLateError, TooManyReadingsError } from './reading-queue'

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

function openThread(): Promise<ReadingThread> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(threadFile(), { resourceLimits: MEMORY })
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

let queue: ReadingQueue | undefined

function readings(): ReadingQueue {
  return queue ??= createReadingQueue(openThread)
}

/** Opens the thread before the first visit. */
export async function startDeckReading(): Promise<void> {
  await readings().open()
}

/** The answer of a route to a text that the thread did not read. */
function readingError(event: H3Event, error: unknown) {
  if (error instanceof DeckTooHeavyError)
    return createError({ statusCode: 422, statusMessage: 'The deck is too heavy to draw', data: { reason: TOO_HEAVY_DECK } })
  if (error instanceof TooManyReadingsError)
    return createError({ statusCode: 429, statusMessage: error.message })
  if (!(error instanceof ReadingLateError))
    console.error(`[reading] the thread stopped: ${(error as Error).message}`)
  setResponseHeader(event, 'Retry-After', 10)
  return createError({ statusCode: 503, statusMessage: 'The server has other decks to read first' })
}

/** Reads the deck of a page: its published version, or the draft an account previews. */
export async function readPage(event: H3Event, raw: string, { slug, draft }: { slug: string, draft: boolean }): Promise<PresentationReading> {
  const left = new AbortController()
  const { res } = event.node
  const onClose = () => left.abort()
  res.once('close', onClose)
  // The reader may have left while the route read the text.
  if (res.closed)
    left.abort()
  try {
    const actor = draft ? await getDeckActor(event, slug) : undefined
    const { reading } = await readings().read('present', raw, {
      for: draft ? 'account' : 'page',
      account: actor && String(actor.id ?? actor.role),
      signal: left.signal,
    })
    return reading
  }
  catch (error) {
    throw readingError(event, error)
  }
  finally {
    res.off('close', onClose)
  }
}
