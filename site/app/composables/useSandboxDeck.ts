import type { ArchiveOrigin } from '@vignettes/core/deck'
import { ARCHIVE_FORMAT, archiveDescription, isArchiveProblem } from '@vignettes/core/deck'
import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { hasSandboxStorage, readSandbox, sandboxKey, writeSandbox } from '../utils/sandbox-storage'

const LOCK = 'vignettes:sandbox'

/**
 * What the tabs of the sandbox say to each other: the one that presents the
 * deck asks for the number of the text in the editor, and may name the slide
 * that the editor then opens (`h/v`); the tab that writes answers with it, and
 * gives each new one.
 */
type TabMessage = { ask: true, slide?: string } | { revision: number }

// An editor open in the same browser answers within this delay, in a tab of the background too.
const ANSWER_MS = 500

/** The channel of the tabs of the sandbox, none when the browser refuses it to the page. */
function openChannel(receive: (message: TabMessage) => void): { send: (message: TabMessage) => void, close: () => void } | undefined {
  try {
    const channel = new BroadcastChannel('vignettes:sandbox')
    channel.onmessage = event => receive(event.data)
    return { send: message => channel.postMessage(message), close: () => channel.close() }
  }
  catch {
    return undefined
  }
}

const storedRevision = () => Number(readSandbox('revision') ?? 0)

/** The origin kept with the deck, none when it does not read as the one of an archive. */
function readOrigin(): ArchiveOrigin | undefined {
  const kept = readSandbox('origin')
  const description = kept === null ? undefined : archiveDescription(`{ "format": ${ARCHIVE_FORMAT}, "origin": ${kept} }`)
  return isArchiveProblem(description) ? undefined : description?.origin
}

/**
 * The deck of the sandbox, the one a browser keeps in `localStorage`: its text,
 * the origin of the archive it was opened from, and a number that grows with each write. `example` is the text of a first visit.
 *
 * One tab writes at a time, the one that holds the Web Lock. The others follow
 * its writes, wait for the lock, and may take it with `takeOver`.
 */
export function useSandboxDeck(example: string) {
  const text = ref(example)
  /** `opening` until the browser has said whether this tab holds the lock. */
  const mode = ref<'opening' | 'writer' | 'reader'>('opening')
  /** The browser refused the last write: the text is in this tab alone. */
  const unsaved = ref(false)
  /** The browser blocks the data of the site: the tab writes alone, and nothing outlives it. */
  const blocked = ref(false)
  /** Grows when the editor must start from an empty undo history, as its key: at a replacement of the deck, and when the tab takes the writing over. */
  const replacement = ref(0)

  // The origin of the text on the page: that of the text kept may be of another deck, when the browser refused this one.
  const origin = shallowRef<ArchiveOrigin>()
  // The number of the last write this tab read or made.
  let revision = 0

  let channel: ReturnType<typeof openChannel>
  let openSlide: ((slide: string) => void) | undefined
  /** Gives the number of the text on the page: past the one kept when the browser refused this text. */
  function announce() {
    if (mode.value === 'writer')
      channel?.send({ revision: revision + Number(unsaved.value) })
  }

  function read() {
    text.value = readSandbox('deck') ?? example
    origin.value = readOrigin()
    revision = storedRevision()
    unsaved.value = false
  }

  function write(value: string) {
    // Another tab took the lock and wrote: its text stays.
    if (storedRevision() > revision)
      return stopWriting()
    unsaved.value = !writeSandbox('deck', value) || !writeSandbox('revision', String(revision + 1))
    if (!unsaved.value)
      revision++
    announce()
  }

  // A browser gives none outside a secure context, and may refuse the ones it
  // gives: the number of the last write alone then tells the tabs apart.
  let locks: LockManager | undefined
  let release: (() => void) | undefined
  let waiting: AbortController | undefined
  let closed = false

  /** Asks for the lock, and tells whether the tab obtained it. The tab then holds it until it loses it or closes. */
  function acquire(from: LockManager, options: LockOptions): Promise<boolean> {
    return new Promise((answer) => {
      let held = false
      from.request(LOCK, options, (lock) => {
        held = Boolean(lock) && !closed
        if (held)
          startWriting(options.steal)
        answer(held)
        if (!held)
          return undefined
        return new Promise<void>((resolve) => {
          release = resolve
        })
      }).catch((error: unknown) => {
        // Another tab took the lock, or this one gave its request up; any other error is a refusal of the browser.
        if ((error as Partial<DOMException> | undefined)?.name !== 'AbortError')
          locks = undefined
        answer(false)
        if (held)
          stopWriting()
      })
    })
  }

  function startWriting(stolen = false) {
    waiting?.abort()
    const refused = unsaved.value
    // With no text kept, the one the browser refused is the only deck of the person.
    const alone = refused && readSandbox('deck') === null
    if (alone)
      revision = storedRevision()
    else
      read()
    // The undo history of a reader holds the texts of the other tab, a deck it
    // replaced included. That of a tab whose text the browser refused holds this
    // text, which Mod-z brings back.
    if (mode.value === 'reader' && !refused)
      replacement.value++
    // The tab that held the lock finds a number greater than its own at its next write.
    if (stolen && writeSandbox('revision', String(revision + 1)))
      revision++
    mode.value = 'writer'
    if (alone)
      write(text.value)
    else
      announce()
  }

  // A tab that loses the lock waits for it again, until the tab that took it closes.
  function stopWriting() {
    if (mode.value !== 'writer' || closed)
      return
    release?.()
    follow()
  }

  function follow() {
    mode.value = 'reader'
    // A text the browser refused is in this tab alone: it stays on screen until the person takes the writing back.
    if (!locks || unsaved.value)
      return
    waiting = new AbortController()
    acquire(locks, { signal: waiting.signal })
  }

  let followImages: ((text: string) => Promise<void> | undefined) | undefined

  /** Shows the text another tab wrote, once the page has its images. */
  async function readNext() {
    const reads = () => mode.value === 'reader' && !unsaved.value
    if (!reads())
      return
    const next = readSandbox('deck')
    const images = next === null ? undefined : followImages?.(next)
    if (images) {
      await images
      // A later write has its own event.
      if (!reads() || readSandbox('deck') !== next)
        return
    }
    read()
  }
  // The number is written after the text: a tab that reads finds both.
  const onStorage = (event: StorageEvent) => event.key === sandboxKey('revision') ? readNext() : undefined

  /**
   * Opens the deck, in the browser alone. `images` loads those of a text of
   * another tab, before this one shows it; `slide` opens the one that the tab of
   * the presentation names.
   */
  async function open(images?: typeof followImages, slide?: typeof openSlide) {
    followImages = images
    openSlide = slide
    blocked.value = !hasSandboxStorage()
    if (blocked.value) {
      mode.value = 'writer'
      return
    }
    read()
    window.addEventListener('storage', onStorage)
    channel = openChannel((message) => {
      if (!('ask' in message) || mode.value !== 'writer')
        return
      announce()
      if (message.slide !== undefined)
        openSlide?.(message.slide)
    })
    locks = navigator.locks
    if (locks && await acquire(locks, { ifAvailable: true }))
      return
    if (closed)
      return
    if (locks)
      follow()
    else
      mode.value = 'writer'
    // Another tab may have written while this one asked for the lock.
    if (storedRevision() > revision)
      await (locks ? readNext() : read())
  }

  /** Writes in this tab; the one that wrote becomes a reader. */
  async function takeOver() {
    if (locks)
      await acquire(locks, { steal: true })
    // Without locks, or with a browser that just refused this one.
    if (!locks)
      startWriting(true)
  }

  /** This tab writes the deck, and no other took the writing since its last write. */
  const writing = () => mode.value === 'writer' && storedRevision() <= revision

  /**
   * Puts another deck in the place of this one, and tells whether it did: a tab
   * that lost the writing and a browser that refuses the new deck leave this one
   * as it is. A browser that blocks its data keeps neither.
   */
  function replace(value: string, from?: ArchiveOrigin): boolean {
    if (!writing()) {
      stopWriting()
      return false
    }
    if (!blocked.value) {
      // The origin of a deck never stays with the text of another, whenever the
      // tab stops: `vignettes push` would take one for a version of the other.
      const put = (deck: string | null, from: string | null) => writeSandbox('origin', null) && writeSandbox('deck', deck) && writeSandbox('origin', from)
      const earlier = [readSandbox('deck'), readSandbox('origin')] as const
      if (!put(value, from ? JSON.stringify(from) : null) || !writeSandbox('revision', String(revision + 1))) {
        put(...earlier)
        return false
      }
      revision++
      unsaved.value = false
    }
    text.value = value
    origin.value = from
    replacement.value++
    announce()
    return true
  }

  onScopeDispose(() => {
    closed = true
    channel?.close()
    release?.()
    waiting?.abort()
    if (import.meta.client)
      window.removeEventListener('storage', onStorage)
  })

  return {
    mode,
    unsaved,
    blocked,
    replacement,
    open,
    takeOver,
    replace,
    writing,
    /** The origin of the archive the text on the page was opened from. */
    origin: () => origin.value,
    /** The text of the editor, kept at each change the person makes. */
    text: computed({
      get: () => text.value,
      set: (value) => {
        // The editor gives back each text it receives.
        if (value === text.value)
          return
        text.value = value
        if (mode.value === 'writer')
          write(value)
      },
    }),
  }
}

/**
 * The deck of the sandbox for the page that presents it, which reads the text
 * kept and never writes. `example` is the text of a first visit.
 */
export function usePresentedSandboxDeck(example: string) {
  const kept = () => readSandbox('deck') ?? example
  const text = ref<string>()
  /** The editor holds a later text, which the browser refused to keep. */
  const older = ref(false)
  /** The text changed in the editor since this page read it. */
  const changed = ref(false)

  // The last number the editor gave.
  let announced = 0
  /** The browser refused to keep the text of the editor, which no other page can read. */
  const refused = () => announced > storedRevision()
  let opening = true
  let answered: (() => void) | undefined
  function compare() {
    // A refusal that comes later stays off the slides: the page says it once the person loads the new text.
    older.value = (opening || older.value) && refused()
    changed.value = !older.value && text.value !== undefined && (refused() || kept() !== text.value)
  }

  let channel: ReturnType<typeof openChannel>
  function hear(message: TabMessage) {
    if (!('revision' in message))
      return
    announced = message.revision
    compare()
    opening = false
    answered?.()
  }

  /** Tells whether a tab of the editor is open, and opens there the slide named. */
  function askEditor(slide?: string): Promise<boolean> {
    return new Promise((resolve) => {
      const silent = setTimeout(resolve, ANSWER_MS, false)
      answered = () => {
        clearTimeout(silent)
        resolve(true)
      }
      channel?.send({ ask: true, slide })
    })
  }

  // The number may come before the text it counts, and the browser may bring the
  // page back as it left it, when the person returns from the editor.
  const onStorage = (event: StorageEvent) => event.key === sandboxKey('revision') ? compare() : undefined
  const onPageShow = (event: PageTransitionEvent) => event.persisted ? compare() : undefined

  /** Reads the deck, in the browser alone. With `settled`, once the editor has had the time to say that it holds a later text. */
  async function open({ settled }: { settled: boolean }) {
    channel = openChannel(hear)
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', onPageShow)
    if (!settled)
      text.value = kept()
    await askEditor()
    opening = false
    if (settled)
      text.value = kept()
  }

  onScopeDispose(() => {
    channel?.close()
    if (import.meta.client) {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', onPageShow)
    }
  })

  return {
    text,
    older,
    changed,
    open,
    askEditor,
    refused,
    /** Whether an open editor holds a text that the browser refused to keep. A closed one took its text away. */
    holdsBack: async () => {
      if (refused() && !await askEditor()) {
        announced = 0
        compare()
      }
      return refused()
    },
    /** The text the browser keeps now. */
    kept,
    /** Reads it in the place of the one on the page. */
    read: () => {
      text.value = kept()
      compare()
    },
  }
}
