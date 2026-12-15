import type { TitleSlide } from '#shared/presentations'
import type { PresentationReading } from '@vignettes/nuxt/presentation-data'
import { createHash } from 'node:crypto'
import { hitRateLimit, rateLimitReached } from './rate-limit'

/** An error that blocks a publication, by its code and its place, without the text of the deck. */
export interface PublicationProblem {
  code: string
  line: number
  column: number
}

/** What the thread answers to each kind of reading. */
export interface ReadingResults {
  /** The slides and the frontmatter of a page. */
  present: { reading: PresentationReading, nodes: number, ms: number }
  /** The errors that block the publication of a text, and its slides when it holds none. */
  check: { problems: PublicationProblem[], present?: ReadingResults['present'] }
  /** What the catalog and the preview image of a link show of a version. */
  outline: { slideCount: number, titleSlide: TitleSlide }
}
export type ReadingKind = keyof ReadingResults

export interface ReadingRequest {
  id: number
  kind: ReadingKind
  raw: string
  /** Over them, the thread answers that it cannot read the text, without its tree. */
  limits: { nodes: number, depth: number }
}
export type ReadingAnswer = { id: number } & ({ result: ReadingResults[ReadingKind] } | { unreadable: string, tooHeavy: boolean })

/** The part of a `Worker` that the queue uses. */
export interface ReadingThread {
  postMessage: (request: ReadingRequest) => void
  terminate: () => unknown
  on: ((event: 'message', listener: (answer: ReadingAnswer) => void) => unknown) & ((event: 'error' | 'messageerror', listener: (error: Error & { code?: string }) => void) => unknown)
}

/** The thread cannot read the text: it takes too long, too much memory, or is too deeply nested. */
export class DeckTooHeavyError extends Error { override name = 'DeckTooHeavyError' }
/** The text holds an error that stops its reading. */
export class BrokenDeckError extends Error { override name = 'BrokenDeckError' }
/** The reading did not start or end in the time of the request. */
export class ReadingLateError extends Error { override name = 'ReadingLateError' }
/** The account already has its readings, or used up its time. */
export class TooManyReadingsError extends Error { override name = 'TooManyReadingsError' }

/** The order of the queue: a published page, a published page whose last reading was slow, the draft or the publication of an account, the catalog. */
const RANKS = { page: 0, slowPage: 1, account: 2, catalog: 3 } as const

export const READING_LIMITS = {
  /** The time of one reading. */
  timeMs: 10_000,
  /** The time of a request, its wait included, under the 30 s after which the router of Scalingo answers 504. */
  requestMs: 25_000,
  /** The nodes of one deck: Vue draws as many in 2 s on half a processor. The longest ordinary text a deck may hold makes 23 000. */
  nodes: 32_000,
  /** The depth of one deck: the thread and the server exchange no tree a few times deeper. */
  depth: 200,
  /** The nodes of the published decks kept in memory, about 200 bytes each. */
  keptNodes: 250_000,
  /** How long a text the thread could not read is refused without another try. */
  refusedMs: 10 * 60_000,
  /** A page whose last reading took longer goes after the others. */
  slowPageMs: 1000,
  /** The readings of an account, running and waiting. */
  accountReadings: 2,
  /** The readings longer than this one count in the time of an account. */
  accountSlowMs: 3000,
  accountTimeMs: 30_000,
  accountWindowMs: 10 * 60_000,
} as const

export interface ReadingOptions {
  for: 'page' | 'account' | 'catalog'
  /** The account the reading counts for. */
  account?: string
  /** The readings of this account have no limit of time: the content token, which the administrator of the instance holds. */
  unlimited?: boolean
  /** The time left to the request. */
  withinMs?: number
  /** Aborted when the reader leaves. */
  signal?: AbortSignal
}

interface Waiter { resolve: (result: any) => void, reject: (error: Error) => void }
interface Job { id: number, key: string, digest: string, kind: ReadingKind, raw: string, rank: number, account?: string, unlimited?: boolean, waiters: Set<Waiter> }

/** Puts an entry at the end of a map, whose first entry is the one used the longest ago. */
function touch<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key)
  map.set(key, value)
}

/** The readings of the decks, one at a time, in a thread that `start` opens. */
export function createReadingQueue(start: () => Promise<ReadingThread>, limits: { [K in keyof typeof READING_LIMITS]: number } = READING_LIMITS) {
  let serial = 0
  let thread: Promise<ReadingThread> | undefined
  /** The thread whose answers count. */
  let live: ReadingThread | undefined
  let running: Job | undefined
  /** Receives what the thread answers to the running job. */
  let onAnswer: (answer: ReadingAnswer) => void = () => {}
  let onStop: (error: Error & { code?: string }) => void = () => {}
  const waiting: Job[] = []
  const jobs = new Map<string, Job>()
  const kept = new Map<string, ReadingResults['present']>()
  const refused = new Map<string, { until: number, error: DeckTooHeavyError | BrokenDeckError }>()
  const durations = new Map<string, number>()

  function open(): Promise<ReadingThread> {
    thread ??= start().then((reader) => {
      live = reader
      // A thread told to stop may still speak: the running job is another one's.
      reader.on('message', answer => live === reader && onAnswer(answer))
      reader.on('error', (error) => {
        if (live === reader)
          onStop(error)
      })
      // The server could not receive the answer.
      reader.on('messageerror', () => {
        if (live === reader)
          onAnswer({ id: running!.id, unreadable: 'answer', tooHeavy: true })
      })
      return reader
    }).catch((error) => {
      thread = undefined
      throw error
    })
    return thread
  }

  function settle(job: Job, act: (waiter: Waiter) => void) {
    jobs.delete(job.key)
    job.waiters.forEach(act)
    job.waiters.clear()
  }

  function keep(digest: string, result: ReadingResults['present']) {
    touch(kept, digest, result)
    let total = [...kept.values()].reduce((sum, { nodes }) => sum + nodes, 0)
    for (const [key, { nodes }] of kept) {
      if (total <= limits.keptNodes)
        break
      kept.delete(key)
      total -= nodes
    }
  }

  /** Remembers how long a text took to read, after its slides left. */
  function remember(digest: string, ms: number) {
    touch(durations, digest, ms)
    if (durations.size > 1000)
      durations.delete(durations.keys().next().value!)
  }

  /** Sends a job to the thread: its result, or the error that tells why there is none. */
  function run(job: Job, reader: ReadingThread): Promise<ReadingResults[ReadingKind]> {
    return new Promise<ReadingResults[ReadingKind]>((resolve, reject) => {
      const close = () => {
        live = undefined
        thread = undefined
        void reader.terminate()
      }
      let late: ReturnType<typeof setImmediate> | undefined
      // A server busy past the limit runs this timer before it takes an answer
      // already there: `setImmediate` lets that answer pass first.
      const timer = setTimeout(() => {
        late = setImmediate(() => {
          close()
          reject(new DeckTooHeavyError('time'))
        })
      }, limits.timeMs)
      const end = () => {
        clearTimeout(timer)
        clearImmediate(late)
      }
      onStop = (error) => {
        end()
        close()
        reject(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new DeckTooHeavyError('memory') : error)
      }
      onAnswer = (answer) => {
        if (answer.id !== job.id)
          return
        end()
        if ('unreadable' in answer)
          reject(answer.tooHeavy ? new DeckTooHeavyError(answer.unreadable) : new BrokenDeckError(answer.unreadable))
        else
          resolve(answer.result)
      }
      reader.postMessage({ id: job.id, kind: job.kind, raw: job.raw, limits: { nodes: limits.nodes, depth: limits.depth } })
    })
  }

  async function next(): Promise<void> {
    if (running || !waiting.length)
      return
    const job = waiting.reduce((first, other) => other.rank < first.rank ? other : first)
    waiting.splice(waiting.indexOf(job), 1)
    running = job
    let started = Date.now()
    try {
      const reader = await open()
      started = Date.now()
      const result = await run(job, reader)
      if (job.kind === 'present' && job.rank < RANKS.account)
        keep(job.digest, result as ReadingResults['present'])
      settle(job, waiter => waiter.resolve(result))
    }
    catch (error) {
      if (error instanceof DeckTooHeavyError || error instanceof BrokenDeckError)
        touch(refused, job.key, { until: Date.now() + limits.refusedMs, error })
      settle(job, waiter => waiter.reject(error as Error))
    }
    const took = Date.now() - started
    if (job.kind !== 'outline')
      remember(job.digest, took)
    if (job.account && !job.unlimited && took > limits.accountSlowMs)
      hitRateLimit(`reading:${job.account}`, limits.accountTimeMs, limits.accountWindowMs, Date.now(), took)
    running = undefined
    // The next thread opens now: the reading that follows does not wait for it.
    void open().catch(() => {})
    void next()
  }

  function refusalOf(key: string): Error | undefined {
    const known = refused.get(key)
    if (known && known.until <= Date.now())
      refused.delete(key)
    if (refused.size > 1000)
      refused.delete(refused.keys().next().value!)
    return refused.get(key)?.error
  }

  function joined(key: string, digest: string, kind: ReadingKind, raw: string, options: ReadingOptions): Job {
    const rank = options.for === 'page'
      ? (durations.get(digest) ?? 0) > limits.slowPageMs ? RANKS.slowPage : RANKS.page
      : RANKS[options.for]
    const known = jobs.get(key)
    if (known) {
      known.rank = Math.min(known.rank, rank)
      return known
    }
    const { account, unlimited } = options
    if (account) {
      const open = [...jobs.values()].filter(job => job.account === account).length
      if (open >= limits.accountReadings || (!unlimited && rateLimitReached(`reading:${account}`, limits.accountTimeMs)))
        throw new TooManyReadingsError('This account reads too many decks at once')
    }
    const job: Job = { id: ++serial, key, digest, kind, raw, rank, account, unlimited, waiters: new Set() }
    jobs.set(key, job)
    waiting.push(job)
    return job
  }

  return {
    /** Opens the thread, before the first reading. */
    open,
    /** Keeps the slides of a text that was just published, for its first visit. */
    keep(raw: string, result: ReadingResults['present']) {
      const digest = digestOf(raw)
      keep(digest, result)
      remember(digest, result.ms)
    },
    async read<K extends ReadingKind>(kind: K, raw: string, options: ReadingOptions): Promise<ReadingResults[K]> {
      const { signal, withinMs = limits.requestMs } = options
      if (signal?.aborted || withinMs <= 0)
        throw new ReadingLateError('The reader left, or has no time left')
      const digest = digestOf(raw)
      const key = `${kind}:${digest}`
      const known = kind === 'present' ? kept.get(digest) : undefined
      if (known) {
        touch(kept, digest, known)
        return known as ReadingResults[K]
      }
      const refusal = refusalOf(key)
      if (refusal)
        throw refusal
      const job = joined(key, digest, kind, raw, options)
      const { promise, resolve, reject } = Promise.withResolvers<ReadingResults[K]>()
      const waiter: Waiter = { resolve, reject }
      job.waiters.add(waiter)
      // The reader left, or waited too long: a text nobody waits for leaves the queue.
      const leave = () => {
        job.waiters.delete(waiter)
        const place = waiting.indexOf(job)
        if (!job.waiters.size && place !== -1) {
          waiting.splice(place, 1)
          jobs.delete(key)
        }
        reject(new ReadingLateError('The reading did not end in time'))
      }
      const timer = setTimeout(leave, withinMs)
      options.signal?.addEventListener('abort', leave, { once: true })
      void next()
      return promise.finally(() => {
        clearTimeout(timer)
        options.signal?.removeEventListener('abort', leave)
      })
    },
  }
}

export type ReadingQueue = ReturnType<typeof createReadingQueue>

function digestOf(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
}
