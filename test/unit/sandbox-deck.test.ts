import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useSandboxDeck } from '../../site/app/composables/useSandboxDeck.ts'

const EXAMPLE = '# Example\n'
const DECK = 'vignettes:sandbox:deck'
const REVISION = 'vignettes:sandbox:revision'
const ORIGIN = 'vignettes:sandbox:origin'
const origin = { instance: 'https://slides.example', slug: 'bilan', published: 'a'.repeat(64) }

interface Holder { give: () => void, lose: () => void }

/** The lock of one browser: a holder, then a queue, as the Web Locks API grants them. */
function fakeLocks() {
  let holder: Holder | undefined
  const queue: (() => void)[] = []
  const next = () => queue.shift()?.()

  function grant(callback: (lock: object) => unknown, settle: { resolve: (value: unknown) => void, reject: (error: Error) => void }) {
    const own: Holder = {
      give: () => settle.resolve(undefined),
      lose: () => settle.reject(new DOMException('stolen', 'AbortError')),
    }
    holder = own
    Promise.resolve(callback({})).then(() => {
      if (holder !== own)
        return
      holder = undefined
      own.give()
      next()
    })
  }

  return {
    request: (_name: string, options: LockOptions, callback: (lock: object | null) => unknown) => new Promise((resolve, reject) => {
      if (options.steal) {
        holder?.lose()
        grant(callback, { resolve, reject })
      }
      else if (!holder) {
        grant(callback, { resolve, reject })
      }
      else if (options.ifAvailable) {
        resolve(callback(null))
      }
      else {
        const wait = () => grant(callback, { resolve, reject })
        queue.push(wait)
        options.signal?.addEventListener('abort', () => {
          if (queue.includes(wait)) {
            queue.splice(queue.indexOf(wait), 1)
            reject(new DOMException('aborted', 'AbortError'))
          }
        })
      }
    }),
  }
}

let stored: Map<string, string>
let full: boolean
// Whether the browser refuses one value.
let refused: (key: string, value: string) => boolean
let tabs: EventTarget

beforeEach(() => {
  stored = new Map()
  full = false
  refused = () => false
  tabs = new EventTarget()
  vi.stubGlobal('window', tabs)
  vi.stubGlobal('navigator', { locks: fakeLocks() })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full || refused(key, value))
        throw new DOMException('full', 'QuotaExceededError')
      stored.set(key, value)
    },
    removeItem: (key: string) => void stored.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())

/** A tab on the sandbox. `close` unmounts its page. */
async function openTab(example = EXAMPLE) {
  const scope = effectScope()
  const deck = scope.run(() => useSandboxDeck(example))!
  await deck.open()
  return { ...deck, close: () => scope.stop() }
}

/** The event the browser sends to the other tabs after a write; the tab that wrote ignores it here. */
function announce() {
  tabs.dispatchEvent(Object.assign(new Event('storage'), { key: REVISION }))
}

const settle = () => new Promise(resolve => setTimeout(resolve))

describe('the deck of the sandbox', () => {
  it('opens the example of the page on a first visit, without keeping it', async () => {
    const tab = await openTab('# Exemple\n')
    expect([tab.mode.value, tab.text.value, stored.size]).toEqual(['writer', '# Exemple\n', 0])
  })

  it('keeps each change at once, under a number that grows', async () => {
    const tab = await openTab()
    tab.text.value = '# One\n'
    tab.text.value = '# Two\n'
    // The editor gives back the text it received.
    tab.text.value = '# Two\n'
    expect(Object.fromEntries(stored)).toEqual({ [DECK]: '# Two\n', [REVISION]: '2' })
    tab.close()
    await settle()
    expect((await openTab()).text.value).toBe('# Two\n')
  })

  it('says that the browser refuses a write, and keeps the next one it takes', async () => {
    const tab = await openTab()
    full = true
    tab.text.value = '# One\n'
    expect([tab.unsaved.value, tab.text.value, stored.size]).toEqual([true, '# One\n', 0])
    full = false
    tab.text.value = '# Two\n'
    expect([tab.unsaved.value, stored.get(DECK)]).toEqual([false, '# Two\n'])
  })

  it('replaces the deck under a new key of the editor', async () => {
    const tab = await openTab()
    tab.text.value = '# One\n'
    tab.replace(EXAMPLE)
    expect([tab.text.value, stored.get(DECK), tab.replacement.value]).toEqual([EXAMPLE, EXAMPLE, 1])
  })
})

describe('the origin of the deck of the sandbox', () => {
  it('stays with the text of its archive through the changes and a reload, and leaves with the deck', async () => {
    const tab = await openTab()
    tab.replace('# One\n', origin)
    tab.text.value = '# One more\n'
    expect([tab.origin(), JSON.parse(stored.get(ORIGIN)!)]).toEqual([origin, origin])
    tab.close()
    await settle()
    const later = await openTab()
    expect(later.origin()).toEqual(origin)
    later.replace(EXAMPLE)
    expect([later.origin(), stored.has(ORIGIN)]).toEqual([undefined, false])
  })

  it('is none when the one kept does not read as an origin', async () => {
    for (const kept of ['{', '{"instance":"javascript:alert(1)"}', JSON.stringify({ ...origin, slug: '../x' }), 'null, "x": 1']) {
      stored.set(ORIGIN, kept)
      const tab = await openTab()
      expect(tab.origin(), kept).toBeUndefined()
      tab.close()
      await settle()
    }
  })

  it('is that of the text on the page, when another tab replaced the deck after the browser refused this text', async () => {
    const first = await openTab()
    const second = await openTab()
    first.replace('# One\n', origin)
    full = true
    first.text.value = '# Refused\n'
    full = false
    await second.takeOver()
    second.replace(EXAMPLE)
    await settle()
    announce()
    expect([first.text.value, first.origin(), second.origin()]).toEqual(['# Refused\n', origin, undefined])
  })
})

describe('a replacement the browser refuses', () => {
  it.each([DECK, ORIGIN, REVISION])('for %s leaves the deck, its origin and its editor as they are', async (key) => {
    const tab = await openTab()
    tab.replace('# One\n', origin)
    const before = Object.fromEntries(stored)
    // The earlier values find their room again.
    refused = (name, value) => name === key && value !== before[key]
    expect(tab.replace('# Two\n', { ...origin, slug: 'autre' })).toBe(false)
    expect([Object.fromEntries(stored), tab.text.value, tab.origin(), tab.replacement.value]).toEqual([before, '# One\n', origin, 1])
  })

  it('never leaves the origin of a deck with the text of another, at any of its writes', async () => {
    const tab = await openTab()
    tab.replace('# One\n', origin)
    const states: unknown[] = []
    const { setItem, removeItem } = localStorage
    const note = () => states.push([stored.get(DECK), stored.has(ORIGIN) && JSON.parse(stored.get(ORIGIN)!).slug])
    localStorage.setItem = (key, value) => [setItem(key, value), note()]
    localStorage.removeItem = key => [removeItem(key), note()]
    tab.replace('# Two\n', { ...origin, slug: 'autre' })
    expect(states).toEqual([['# One\n', false], ['# Two\n', false], ['# Two\n', 'autre'], ['# Two\n', 'autre']])
  })

  it('because another tab took the writing turns this one to reading', async () => {
    const tab = await openTab()
    tab.text.value = '# One\n'
    stored.set(DECK, '# Two\n')
    stored.set(REVISION, '9')
    expect([tab.replace(EXAMPLE), tab.mode.value, stored.get(DECK)]).toEqual([false, 'reader', '# Two\n'])
  })
})

describe('a browser that refuses', () => {
  const refuse = () => {
    throw new DOMException('denied', 'SecurityError')
  }

  it('the data of the site lets the tab write, and says from the start that it keeps nothing', async () => {
    vi.stubGlobal('navigator', { locks: { request: async () => refuse() } })
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: refuse })
    const tab = await openTab()
    expect([tab.mode.value, tab.blocked.value, tab.text.value]).toEqual(['writer', true, EXAMPLE])
    tab.text.value = '# One\n'
    tab.replace('# Two\n')
    expect([tab.mode.value, tab.text.value]).toEqual(['writer', '# Two\n'])
  })

  it('its locks alone lets the tab write and keep its text', async () => {
    vi.stubGlobal('navigator', { locks: { request: async () => refuse() } })
    const tab = await openTab()
    tab.text.value = '# One\n'
    expect([tab.mode.value, tab.blocked.value, stored.get(DECK)]).toEqual(['writer', false, '# One\n'])
    const second = await openTab()
    second.text.value = '# Two\n'
    tab.text.value = '# One more\n'
    expect([tab.mode.value, stored.get(DECK)]).toEqual(['reader', '# Two\n'])
    await tab.takeOver()
    expect([tab.mode.value, tab.text.value]).toEqual(['writer', '# Two\n'])
  })
})

describe('two tabs of the sandbox', () => {
  it('a tab reads while another writes, and writes once that one closes', async () => {
    const first = await openTab()
    const second = await openTab()
    expect([first.mode.value, second.mode.value]).toEqual(['writer', 'reader'])

    first.text.value = '# One\n'
    announce()
    expect(second.text.value).toBe('# One\n')
    second.text.value = '# Refused\n'
    second.replace(EXAMPLE)
    expect([stored.get(DECK), second.replacement.value]).toEqual(['# One\n', 0])

    first.close()
    await settle()
    expect([second.mode.value, second.text.value]).toEqual(['writer', '# One\n'])
  })

  it('a tab waits for the images of a text before it shows it, and skips a text replaced meanwhile', async () => {
    const first = await openTab()
    const scope = effectScope()
    const second = scope.run(() => useSandboxDeck(EXAMPLE))!
    let loaded = () => {}
    await second.open(() => new Promise<void>((resolve) => {
      loaded = resolve
    }))
    first.text.value = '# One\n'
    announce()
    expect(second.text.value).toBe(EXAMPLE)
    const earlier = loaded
    first.text.value = '# Two\n'
    announce()
    earlier()
    await settle()
    expect(second.text.value).toBe(EXAMPLE)
    loaded()
    await settle()
    expect(second.text.value).toBe('# Two\n')
  })

  it('a tab shows the text written while it asked for the lock', async () => {
    const first = await openTab()
    first.text.value = '# One\n'
    const second = effectScope().run(() => useSandboxDeck(EXAMPLE))!
    const opening = second.open()
    first.text.value = '# Two\n'
    announce()
    await opening
    expect([second.mode.value, second.text.value]).toEqual(['reader', '# Two\n'])
  })

  it('a tab takes the lock, and the other gets it back once that one closes', async () => {
    const first = await openTab()
    const second = await openTab()
    first.text.value = '# One\n'
    await second.takeOver()
    await settle()
    expect([first.mode.value, second.mode.value]).toEqual(['reader', 'writer'])
    second.text.value = '# Two\n'
    expect(stored.get(DECK)).toBe('# Two\n')
    second.close()
    await settle()
    expect([first.mode.value, first.text.value]).toEqual(['writer', '# Two\n'])
  })

  it('a tab that lost the lock keeps its next change on screen alone, before the browser tells it of the loss', async () => {
    const first = await openTab()
    const second = await openTab()
    first.text.value = '# One\n'
    const taken = second.takeOver()
    first.text.value = '# One more\n'
    expect([first.mode.value, first.text.value, stored.get(DECK)]).toEqual(['reader', '# One more\n', '# One\n'])
    await taken
    await settle()
    expect([first.mode.value, second.mode.value]).toEqual(['reader', 'writer'])
  })
  it('a tab that takes over from another starts with an empty undo history', async () => {
    const first = await openTab()
    const second = await openTab()
    expect(second.replacement.value).toBe(0)
    first.text.value = '# One\n'
    announce()
    first.replace(EXAMPLE)
    announce()
    first.close()
    await settle()
    expect([second.mode.value, second.text.value, second.replacement.value]).toEqual(['writer', EXAMPLE, 1])
  })

  it('a tab keeps on screen the text the browser refused, whatever another tab writes', async () => {
    const first = await openTab()
    const second = await openTab()
    full = true
    first.text.value = '# Refused\n'
    full = false
    await second.takeOver()
    await settle()
    second.text.value = '# Two\n'
    announce()
    expect([first.mode.value, first.text.value, first.unsaved.value]).toEqual(['reader', '# Refused\n', true])

    second.close()
    await settle()
    expect([first.mode.value, first.text.value]).toEqual(['reader', '# Refused\n'])

    // The editor takes the text the other tab kept as a change, which its undo history holds.
    await first.takeOver()
    expect([first.mode.value, first.text.value, first.unsaved.value, first.replacement.value]).toEqual(['writer', '# Two\n', false, 0])
    expect(stored.get(DECK)).toBe('# Two\n')
  })

  it('a tab keeps the text the browser refused when no text was ever kept, and saves it once the browser takes it', async () => {
    const first = await openTab()
    const second = await openTab()
    full = true
    first.text.value = '# Refused\n'
    await second.takeOver()
    await settle()
    await first.takeOver()
    expect([first.mode.value, first.text.value, first.unsaved.value]).toEqual(['writer', '# Refused\n', true])
    full = false
    await second.takeOver()
    await settle()
    await first.takeOver()
    expect([first.text.value, first.unsaved.value, stored.get(DECK)]).toEqual(['# Refused\n', false, '# Refused\n'])
  })
})
