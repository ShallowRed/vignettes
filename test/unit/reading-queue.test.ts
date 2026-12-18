import type { Worker } from 'node:worker_threads'
import type { ReadingAnswer, ReadingRequest, ReadingThread } from '../../layers/studio/server/utils/reading-queue'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { deckFormat } from '../../layers/studio/server/reading/deck-format'
import { openThread } from '../../layers/studio/server/utils/deck-reading'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { createReadingQueue, DeckTooHeavyError, READING_LIMITS, ReadingLateError, TooManyReadingsError } from '../../layers/studio/server/utils/reading-queue'

/** Threads that answer when the test says so, and the texts they received. */
function fakeThreads() {
  const texts: string[] = []
  let opened = 0
  let current: { request?: ReadingRequest, message: (answer: ReadingAnswer) => void, error: (error: Error & { code?: string }) => void, messageerror: () => void }
  const start = async (): Promise<ReadingThread> => {
    opened++
    const thread: typeof current = { message: () => {}, error: () => {}, messageerror: () => {} }
    current = thread
    return {
      postMessage: (request) => {
        texts.push(request.raw)
        thread.request = request
      },
      terminate: () => {},
      on: (event: string, listener: any) => { thread[event as 'message' | 'error' | 'messageerror'] = listener },
    }
  }
  const settled = () => vi.advanceTimersByTimeAsync(0)
  return {
    start,
    texts,
    opened: () => opened,
    /** The thread open now, which the test keeps to speak for it later. */
    current: () => current,
    async answer(nodes = 10) {
      await settled()
      const { id, raw } = current.request!
      current.message({ id, result: { reading: { slides: [], frontmatter: { title: raw } }, nodes, ms: 0 } })
      await settled()
    },
    async stop(code: string) {
      await settled()
      current.error(Object.assign(new Error(code), { code }))
      await settled()
    },
  }
}

/**
 * A thread the server opens, written for the test: the text "heavy" takes
 * 400 MB, more than the limit of the thread, "endless" never ends, and any other
 * text is read at once.
 */
function testThread(): URL {
  const folder = mkdtempSync(join(tmpdir(), 'reading-thread-'))
  onTestFinished(() => rmSync(folder, { recursive: true }))
  const file = join(folder, 'thread.mjs')
  writeFileSync(file, `import { getHeapStatistics } from 'node:v8'
import { parentPort } from 'node:worker_threads'
parentPort.postMessage({ format: ${JSON.stringify(deckFormat())}, heapLimit: getHeapStatistics().heap_size_limit })
parentPort.on('message', ({ id, raw }) => {
  const kept = []
  for (let index = 0; raw === 'heavy' && index < 400; index++)
    kept.push(new Array(131072).fill(index))
  while (raw === 'endless') {}
  parentPort.postMessage({ id, result: { reading: { slides: [], frontmatter: { title: raw } }, nodes: kept.length, ms: 0 } })
})
`)
  return pathToFileURL(file)
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  resetRateLimits()
})

const page = { for: 'page' } as const
const draftOf = (account: string) => ({ for: 'account', account } as const)

describe('the readings of the decks', () => {
  it('sends a text once for the readers who ask it together, and for those who come after', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    const together = [queue.read('present', 'a', page), queue.read('present', 'a', page)]
    await threads.answer()
    expect((await Promise.all(together)).map(result => result.reading.frontmatter.title)).toEqual(['a', 'a'])
    await queue.read('present', 'a', page)
    expect(threads.texts).toEqual(['a'])
  })

  it('reads a published page before the drafts, and before a page whose last reading was slow', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start, { ...READING_LIMITS, keptNodes: 0 })
    const slow = queue.read('present', 'slow', page)
    await vi.advanceTimersByTimeAsync(READING_LIMITS.slowPageMs + 1)
    await threads.answer()
    await slow
    // A second deck takes the one place kept.
    const other = queue.read('present', 'other', page)
    await threads.answer()
    await other

    void queue.read('present', 'first', page)
    void queue.read('present', 'draft', draftOf('1'))
    void queue.read('present', 'slow', page)
    void queue.read('present', 'quick', page)
    for (let i = 0; i < 4; i++)
      await threads.answer()
    expect(threads.texts.slice(2)).toEqual(['first', 'quick', 'slow', 'draft'])
  })

  it('reads for the catalog after the pages and the accounts, and keeps its time apart from that of the page', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    void queue.read('present', 'first', page)
    const outline = queue.read('outline', 'same', { for: 'catalog' })
    void queue.read('check', 'draft', draftOf('1'))
    void queue.read('present', 'page', page)
    for (let i = 0; i < 3; i++)
      await threads.answer()
    expect(threads.texts).toEqual(['first', 'page', 'draft', 'same'])
    await vi.advanceTimersByTimeAsync(READING_LIMITS.slowPageMs + 1)
    await threads.answer()
    await outline

    void queue.read('present', 'before', page)
    void queue.read('present', 'same', page)
    void queue.read('present', 'after', page)
    for (let i = 0; i < 3; i++)
      await threads.answer()
    expect(threads.texts.slice(4)).toEqual(['before', 'same', 'after'])
  })

  it('takes an answer that arrived while the server was busy past the limit of time', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    const reading = queue.read('present', 'a', page)
    await vi.advanceTimersByTimeAsync(0)
    const { request, message } = threads.current()
    // The timer runs first, then the message that waited beside it.
    setTimeout(() => setImmediate(() => message({ id: request!.id, result: { reading: { slides: [], frontmatter: {} }, nodes: 1, ms: 1 } })), READING_LIMITS.timeMs - 1)
    vi.advanceTimersByTime(READING_LIMITS.timeMs)
    await vi.advanceTimersByTimeAsync(0)
    await expect(reading).resolves.toBeDefined()
  })

  it.each([
    ['takes too long', (threads: ReturnType<typeof fakeThreads>) => vi.advanceTimersByTimeAsync(READING_LIMITS.timeMs + threads.texts.length)],
    ['takes too much memory', (threads: ReturnType<typeof fakeThreads>) => threads.stop('ERR_WORKER_OUT_OF_MEMORY')],
  ])('refuses a text that %s without reading it again, and reads the next one in another thread', async (_, stop) => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    const refusal = expect(queue.read('present', 'heavy', page)).rejects.toThrow(DeckTooHeavyError)
    await vi.advanceTimersByTimeAsync(0)
    await stop(threads)
    await refusal
    await expect(queue.read('present', 'heavy', page)).rejects.toThrow(DeckTooHeavyError)
    const next = queue.read('present', 'next', page)
    await threads.answer()
    await expect(next).resolves.toBeDefined()
    expect(threads.texts).toEqual(['heavy', 'next'])
    expect(threads.opened()).toBe(2)
  })

  it.each([
    ['memory', 'heavy', READING_LIMITS],
    ['time', 'endless', { ...READING_LIMITS, timeMs: 500 }],
  ] as const)('stops the thread the server opens on a text that passes its %s, and reads the next one in another', async (cause, raw, limits) => {
    vi.useRealTimers()
    const file = testThread()
    const opened: Worker[] = []
    const queue = createReadingQueue(async () => {
      const thread = await openThread(file)
      opened.push(thread as Worker)
      return thread
    }, limits)
    await expect(queue.read('present', raw, page)).rejects.toThrow(new DeckTooHeavyError(cause))
    await expect(queue.read('present', 'next', page)).resolves.toMatchObject({ reading: { frontmatter: { title: 'next' } } })
    expect(opened).toHaveLength(2)
    // A stopped thread has no id.
    await expect.poll(() => opened[0]!.threadId).toBe(-1)
  }, 20_000)

  it('refuses at once a text whose slides the thread cannot send', async () => {
    const threads = fakeThreads()
    const refusal = expect(createReadingQueue(threads.start).read('present', 'a', page)).rejects.toThrow(DeckTooHeavyError)
    await vi.advanceTimersByTimeAsync(0)
    threads.current().messageerror()
    await refusal
  })

  it('reads a refused text again after a while', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    const refusal = expect(queue.read('present', 'a', page)).rejects.toThrow(DeckTooHeavyError)
    await threads.stop('ERR_WORKER_OUT_OF_MEMORY')
    await refusal
    await vi.advanceTimersByTimeAsync(READING_LIMITS.refusedMs + 1)
    const again = queue.read('present', 'a', page)
    await threads.answer()
    await expect(again).resolves.toBeDefined()
  })

  it('does not hold against a text the error of the thread stopped before it', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    const refusal = expect(queue.read('present', 'heavy', page)).rejects.toThrow(DeckTooHeavyError)
    await vi.advanceTimersByTimeAsync(0)
    const stopped = threads.current()
    await vi.advanceTimersByTimeAsync(READING_LIMITS.timeMs + 1)
    await refusal
    const next = queue.read('present', 'next', page)
    await vi.advanceTimersByTimeAsync(0)
    stopped.error(Object.assign(new Error('late'), { code: 'ERR_WORKER_OUT_OF_MEMORY' }))
    await threads.answer()
    await expect(next).resolves.toBeDefined()
    expect(threads.opened()).toBe(2)
  })

  it('reads again a text whose thread stopped for another reason', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    const failure = expect(queue.read('present', 'a', page)).rejects.toThrow('ERR_OTHER')
    await threads.stop('ERR_OTHER')
    await failure
    const again = queue.read('present', 'a', page)
    await threads.answer()
    await expect(again).resolves.toBeDefined()
  })

  it('answers a request that waits too long, and drops the text nobody waits for', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    void queue.read('present', 'first', page)
    const late = expect(queue.read('present', 'late', { ...page, withinMs: 50 })).rejects.toThrow(ReadingLateError)
    const closed = new AbortController()
    const left = expect(queue.read('present', 'left', { ...page, signal: closed.signal })).rejects.toThrow(ReadingLateError)
    await vi.advanceTimersByTimeAsync(51)
    closed.abort()
    await Promise.all([late, left])
    await expect(queue.read('present', 'gone', { ...page, signal: closed.signal })).rejects.toThrow(ReadingLateError)
    await threads.answer()
    expect(threads.texts).toEqual(['first'])
  })

  it('gives an account two readings at once, the same text counted once', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    for (const text of ['a', 'b', 'b'])
      void queue.read('present', text, draftOf('1'))
    await expect(queue.read('present', 'c', draftOf('1'))).rejects.toThrow(TooManyReadingsError)
    void queue.read('present', 'c', draftOf('2'))
    for (let i = 0; i < 3; i++)
      await threads.answer()
    expect(threads.texts).toEqual(['a', 'b', 'c'])
  })

  it('leaves out of the time of an account the readings that are not slow', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    for (let i = 0; i < 20; i++) {
      const reading = queue.read('present', `draft ${i}`, draftOf('1'))
      await vi.advanceTimersByTimeAsync(READING_LIMITS.accountSlowMs - 100)
      await threads.answer()
      await expect(reading).resolves.toBeDefined()
    }
  })

  it('stops the drafts of an account whose slow readings used up its time, and not those of another', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    for (let i = 0; i < READING_LIMITS.accountTimeMs / READING_LIMITS.timeMs; i++) {
      const refusal = expect(queue.read('present', `heavy ${i}`, draftOf('1'))).rejects.toThrow(DeckTooHeavyError)
      await vi.advanceTimersByTimeAsync(READING_LIMITS.timeMs + 1)
      await refusal
    }
    await expect(queue.read('present', 'a', draftOf('1'))).rejects.toThrow(TooManyReadingsError)
    const other = queue.read('present', 'a', draftOf('2'))
    await threads.answer()
    await expect(other).resolves.toBeDefined()
  })

  it('gives the content token no limit of time', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    for (let i = 0; i < 4; i++) {
      const refusal = expect(queue.read('check', `heavy ${i}`, { for: 'account', account: 'content-token', unlimited: true })).rejects.toThrow(DeckTooHeavyError)
      await vi.advanceTimersByTimeAsync(READING_LIMITS.timeMs + 1)
      await refusal
    }
  })

  it('finds at its first visit the slides of a deck just published', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start)
    const result = { reading: { slides: [], frontmatter: {} }, nodes: 10, ms: 2000 }
    queue.keep('a', result)
    expect(await queue.read('present', 'a', page)).toBe(result)
    expect(threads.texts).toEqual([])
  })

  it('keeps the published decks under its limit of nodes, the one used the longest ago leaving first, and no draft', async () => {
    const threads = fakeThreads()
    const queue = createReadingQueue(threads.start, { ...READING_LIMITS, keptNodes: 20 })
    for (const [text, options] of [['a', page], ['b', page], ['draft', draftOf('1')]] as const) {
      const reading = queue.read('present', text, options)
      await threads.answer(10)
      await reading
    }
    await queue.read('present', 'a', page)
    const third = queue.read('present', 'c', page)
    await threads.answer(10)
    await third
    await queue.read('present', 'a', page)
    expect(threads.texts).toEqual(['a', 'b', 'draft', 'c'])
    for (const text of ['b', 'draft']) {
      void queue.read('present', text, page)
      await threads.answer(10)
    }
    expect(threads.texts.slice(4)).toEqual(['b', 'draft'])
  })
})
