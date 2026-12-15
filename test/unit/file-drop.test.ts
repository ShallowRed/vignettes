import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useFileDrop } from '../../packages/editor/src/composables/useFileDrop'

// The composable listens once its component is mounted.
vi.mock('vue', async original => ({ ...await original<typeof import('vue')>(), onMounted: (act: () => void) => act(), onBeforeUnmount: () => {} }))

let page: EventTarget
beforeEach(() => {
  page = new EventTarget()
  vi.stubGlobal('window', page)
})
afterEach(() => vi.unstubAllGlobals())

/** Sends a drag event over the zone, with the types that the browser gives at this moment. */
function drag(name: 'dragover' | 'drop', types: readonly string[], files: readonly string[] = []) {
  const dataTransfer = { types: ['Files'], items: types.map(type => ({ kind: 'file', type })), files, dropEffect: '' }
  // `target` is read-only on an event: the zone holds every target.
  const event = Object.assign(new Event(name, { cancelable: true }), { dataTransfer })
  page.dispatchEvent(event)
  return { effect: dataTransfer.dropEffect, kept: event.defaultPrevented }
}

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

it('refuses a file of another type from the gesture on, and keeps the page', () => {
  const { over, taken } = openZone()
  expect([drag('dragover', ['text/markdown']), over.value]).toEqual([{ effect: 'none', kept: true }, false])
  expect([drag('drop', ['text/markdown'], ['README.md']).kept, taken]).toEqual([true, []])
})
