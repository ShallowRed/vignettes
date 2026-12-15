// The thread that reads the decks for the server (docs/decisions/0036). It is
// built apart from the server (layers/studio/build/reading-thread.ts): an import
// of a module of the server would start a second server in the thread.

import type { ReadingRequest } from '../utils/reading-queue'
import { getHeapStatistics } from 'node:v8'
import { parentPort } from 'node:worker_threads'
import { answerTo } from './answer'
import { deckFormat } from './deck-format'
import { registerFormat } from './register-format'

registerFormat()

parentPort!.on('message', async (request: ReadingRequest) => {
  const answer = await answerTo(request)
  try {
    parentPort!.postMessage(answer)
  }
  catch (error) {
    // The tree is too deep to send.
    parentPort!.postMessage({ id: request.id, unreadable: (error as Error).message, tooHeavy: true })
  }
})
parentPort!.postMessage({ format: deckFormat(), heapLimit: getHeapStatistics().heap_size_limit })
