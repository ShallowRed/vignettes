import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useFileDrop } from '../../packages/editor/src/composables/useFileDrop'
import { useSandboxFileDrop } from '../../site/app/composables/useSandboxFileDrop'

// The composable listens once its component is mounted.
vi.mock('vue', async original => ({ ...await original<typeof import('vue')>(), onMounted: (act: () => void) => act(), onBeforeUnmount: () => {} }))

let page: EventTarget
beforeEach(() => {
  page = new EventTarget()
  vi.stubGlobal('window', page)
})
afterEach(() => vi.unstubAllGlobals())

/** Sends a drag event over the zone, with the types that the browser gives at this moment. */
function drag(name: 'dragenter' | 'dragover' | 'dragleave' | 'drop', types: readonly string[], files: readonly unknown[] = [], target?: object) {
  const dataTransfer = { types: ['Files'], items: types.map(type => ({ kind: 'file', type })), files, dropEffect: '' }
  const event = Object.assign(new Event(name, { cancelable: true }), { dataTransfer })
  if (target)
    Object.defineProperty(event, 'target', { value: target })
  page.dispatchEvent(event)
  return { effect: dataTransfer.dropEffect, kept: event.defaultPrevented }
}

/** A zone that holds every target. */
function openZone() {
  const taken: unknown[] = []
  const zone = ref({ contains: () => true } as unknown as HTMLElement)
  const { over } = useFileDrop({ zone, accepts: types => types.some(type => !type || type.startsWith('image/')), take: files => taken.push(files) })
  return { over, taken }
}

it('takes a file whose type comes at the drop alone, whatever it is', () => {
  const { over, taken } = openZone()
  expect([drag('dragover', []), over.value]).toEqual([{ effect: 'copy', kept: true }, true])
  expect(drag('drop', ['text/markdown'], ['README.md']).kept).toBe(true)
  expect([taken, over.value]).toEqual([[['README.md']], false])
})

it('refuses an image dragged from the page, until it leaves the page without the end of its drag', () => {
  const { over, taken } = openZone()
  const element = { isConnected: true }
  page.dispatchEvent(Object.defineProperty(new Event('dragstart'), 'target', { value: element }))
  expect([drag('dragover', ['image/png']), over.value]).toEqual([{ effect: 'none', kept: true }, false])
  element.isConnected = false
  expect([drag('dragover', ['image/png']), over.value]).toEqual([{ effect: 'copy', kept: true }, true])
  drag('drop', ['image/png'], ['plan.png'])
  expect(taken).toEqual([['plan.png']])
})

it('takes a file whose last move brings another element under it', () => {
  const { over, taken } = openZone()
  drag('dragover', ['image/png'])
  expect([drag('dragenter', ['image/png']), over.value]).toEqual([{ effect: 'copy', kept: true }, true])
  drag('drop', ['image/png'], ['plan.png'])
  expect(taken).toEqual([['plan.png']])
})

it('takes a file whose last move brings another element under it, in a browser that leaves the first one without naming the next', () => {
  const { over, taken } = openZone()
  drag('dragover', ['image/png'])
  drag('dragenter', ['image/png'])
  drag('dragleave', ['image/png'])
  expect(over.value).toBe(false)
  drag('drop', ['image/png'], ['plan.png'])
  expect(taken).toEqual([['plan.png']])
})

it('refuses a file of another type from the gesture on, and keeps the page', () => {
  const { over, taken } = openZone()
  expect([drag('dragover', ['text/markdown']), over.value]).toEqual([{ effect: 'none', kept: true }, false])
  expect([drag('drop', ['text/markdown'], ['README.md']).kept, taken]).toEqual([true, []])
})

describe('a deck file dropped on the sandbox', () => {
  const open = (active = true) => {
    const taken: unknown[] = []
    const { over } = useSandboxFileDrop({ active: ref(active), take: file => taken.push(file) })
    return { over, taken }
  }
  const notes = { name: 'notes.md' }
  const text = { closest: () => ({}) }

  it('opens, whether the browser gives its type during the drag, another one or no file at all', () => {
    const { over, taken } = open()
    for (const [types, shown] of [[['text/markdown'], true], [['application/x-moz-file'], false], [[''], false], [[], false]] as const) {
      expect([drag('dragover', types), over.value]).toEqual([{ effect: 'copy', kept: true }, shown])
      expect([drag('drop', types, [notes]).kept, over.value]).toEqual([true, false])
    }
    expect(taken).toEqual([notes, notes, notes, notes])
  })

  it('opens when its last move brings another element under it', () => {
    const { over, taken } = open()
    expect([drag('dragenter', ['text/markdown']), over.value]).toEqual([{ effect: 'copy', kept: true }, true])
    drag('drop', ['text/markdown'], [notes])
    expect(taken).toEqual([notes])
  })

  it('opens over the text too, which keeps the drag of a file of unknown type', () => {
    const { taken } = open()
    expect(drag('dragover', [], [], text)).toEqual({ effect: '', kept: false })
    expect(drag('drop', [], [notes], text).kept).toBe(true)
    expect(taken).toEqual([notes])
  })

  it('takes a lone file of another type outside the text, for the page to refuse it', () => {
    const { over, taken } = open()
    const sheet = { name: 'budget.csv', type: 'text/csv' }
    expect([drag('dragover', ['text/csv']), over.value]).toEqual([{ effect: 'copy', kept: true }, false])
    expect([drag('drop', ['text/csv'], [sheet]).kept, drag('drop', ['text/csv'], [sheet], text).kept]).toEqual([true, false])
    expect(taken).toEqual([sheet])
  })

  it('leaves every other file to the editor', () => {
    const { over, taken } = open()
    expect([drag('dragover', ['image/png']).kept, drag('dragover', ['text/markdown', 'text/markdown']).kept, over.value]).toEqual([false, false, false])
    expect([drag('drop', [], [{ name: 'plan.svg', type: 'image/svg+xml' }]).kept, drag('drop', [], [notes, notes]).kept]).toEqual([false, false])
    expect(taken).toEqual([])
  })

  it('stays out while the page takes none', () => {
    const { taken } = open(false)
    expect([drag('dragover', ['text/markdown']).kept, drag('drop', ['text/markdown'], [notes]).kept, taken]).toEqual([false, false, []])
  })
})
