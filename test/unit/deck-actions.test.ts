import type { PresentationListItem } from '#shared/presentations'
import { expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { useDeckActions } from '../../layers/studio/src/composables/useDeckActions'

const session = vi.hoisted(() => ({ space: undefined as { id: number } | undefined }))
vi.mock('../../layers/studio/src/components/DeckLifecycleModal.vue', () => ({ default: {} }))
vi.mock('../../layers/studio/src/composables/useDeckDownload', () => ({ useDeckDownload: () => ({}) }))
vi.mock('../../layers/studio/src/composables/useAppSession', () => ({ useAppSession: () => ({ space: ref(session.space) }) }))
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
vi.stubGlobal('useOverlay', () => ({}))
vi.stubGlobal('computed', computed)

it.each([
  ['on an instance without the space addresses', undefined, ['catalog.lifecycle.freeze.menu', 'catalog.lifecycle.archive.menu']],
  ['in the first space', { id: 1 }, ['catalog.lifecycle.freeze.menu', 'catalog.lifecycle.archive.menu']],
  ['in a second space', { id: 2 }, []],
])('the menu of a deck with an alias, %s', (_, space, labels) => {
  session.space = space
  const { deckActions } = useDeckActions(() => {})
  expect(deckActions({ slug: 'talk', lifecycle: 'live', alias: 'demo' } as PresentationListItem, true).lifecycle.map(entry => entry.label)).toEqual(labels)
})
