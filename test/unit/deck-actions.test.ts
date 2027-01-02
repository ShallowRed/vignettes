import type { PresentationListItem } from '#shared/presentations'
import { expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { useDeckActions } from '../../layers/studio/src/composables/useDeckActions'

const session = vi.hoisted(() => ({ space: undefined as { id: number } | undefined, copyTargets: [] as { id: number }[] }))
vi.mock('../../layers/studio/src/components/DeckLifecycleModal.vue', () => ({ default: {} }))
vi.mock('../../layers/studio/src/composables/useDeckDownload', () => ({ useDeckDownload: () => ({}) }))
vi.mock('../../layers/studio/src/composables/useAppSession', () => ({ useAppSession: () => ({ space: ref(session.space) }) }))
vi.mock('../../layers/studio/src/composables/useSpaceCopy', () => ({ useSpaceCopy: () => ({ targets: ref(session.copyTargets) }) }))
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

it.each([
  ['an account that manages the catalog', true, ['catalog.deck.metadata', 'catalog.deck.share']],
  ['a collaborator who may share it', false, ['catalog.deck.share']],
])('the menu of a frozen deck, for %s, holds its settings and its sharing', (_, admin, labels) => {
  const { deckActions } = useDeckActions(() => {})
  const { manage, family, trash } = deckActions({ slug: 'talk', lifecycle: 'frozen', alias: 'demo', canShare: true } as PresentationListItem, admin)
  expect([...manage, ...family, ...trash].map(entry => entry.label)).toEqual(labels)
})

it.each([
  ['an account that writes decks in both spaces', true, [{ id: 2 }], ['space.copy.menu']],
  ['an account without another space', true, [], []],
  ['a collaborator of the deck', false, [{ id: 2 }], []],
])('the menu of a frozen deck copies it to another space for %s', (_, admin, targets, labels) => {
  session.copyTargets = targets
  const { deckActions } = useDeckActions(() => {})
  const { family } = deckActions({ slug: 'talk', lifecycle: 'frozen', canShare: true } as PresentationListItem, admin)
  expect(family.map(entry => entry.label)).toEqual(labels)
})
