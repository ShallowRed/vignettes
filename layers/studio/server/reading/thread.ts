// The thread that reads the decks for the server (docs/decisions/0036). It is
// built apart from the server (layers/studio/build/reading-thread.ts): an import
// of a module of the server would start a second server in the thread.

import type { ReadingAnswer, ReadingRequest } from '../utils/reading-queue'
import { getHeapStatistics } from 'node:v8'
import { parentPort } from 'node:worker_threads'
import { forgetParsedSlides, readPresentationText } from '@vignettes/nuxt/presentation-data'
import { deckFormat } from './deck-format'
import { measureSlides } from './measure-slides'
import { registerFormat } from './register-format'

registerFormat()

async function answer({ id, raw, limits }: ReadingRequest): Promise<ReadingAnswer> {
  const reading = await readPresentationText(raw)
  const { nodes, depth } = measureSlides(reading.slides)
  if (nodes > limits.nodes)
    return { id, unreadable: 'nodes' }
  // The server could not receive a tree this deep, nor Vue draw it.
  if (depth > limits.depth)
    return { id, unreadable: 'depth' }
  return { id, result: { reading, nodes } }
}

parentPort!.on('message', async (request: ReadingRequest) => {
  try {
    parentPort!.postMessage(await answer(request))
  }
  catch (error) {
    parentPort!.postMessage({ id: request.id, unreadable: (error as Error).message })
  }
  // The server keeps the slides it draws: kept here too, they would fill the memory of the thread.
  forgetParsedSlides()
})
parentPort!.postMessage({ format: deckFormat(), heapLimit: getHeapStatistics().heap_size_limit })
