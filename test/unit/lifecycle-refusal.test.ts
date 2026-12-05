import type { BundleState, DirectoryEntryNames, LifecycleDeck } from '../../layers/studio/shared/presentations'
import { describe, expect, it } from 'vitest'
import { bundleNameClash, freezeRefusal, unfreezeRefusal } from '../../layers/studio/shared/presentations'

const TEXT = '---\ntitle: Talk\n---\n\n# Talk\n'
const deck: LifecycleDeck = { slug: 'talk', alias: 'talk', lifecycle: 'live', publishedText: TEXT }
const bundle: BundleState & { name: string } = { name: 'talk-2026', page: true, source: TEXT, base: 'https://static.example/frozen/secret/' }
const others: DirectoryEntryNames[] = [{ slug: 'notes', alias: 'notes-alias', frozenBundle: 'notes-2026' }]

describe('freezeRefusal', () => {
  it.each([
    ['a deck without alias', { ...deck, alias: undefined }, bundle, true, 'no-alias'],
    ['a bundle without the page of the deck', deck, { ...bundle, page: false }, true, 'no-bundle'],
    ['a bundle without publication address, on an instance with a static bucket', deck, { ...bundle, base: null }, true, 'unpublished'],
    ['a bundle without its text', deck, { ...bundle, source: null }, true, 'stale'],
    ['a bundle built from another text', deck, { ...bundle, source: `${TEXT}\n` }, true, 'stale'],
    ['a deck without published version', { ...deck, publishedText: null }, { ...bundle, source: null }, true, 'stale'],
    ['a frozen deck frozen again', { ...deck, lifecycle: 'frozen' as const }, bundle, true, 'already'],
    ['a bundle named as the bundle of another deck', deck, { ...bundle, name: 'notes-2026' }, true, 'name-taken'],
  ] as const)('refuses %s', (_, d, b, staticBucket, reason) => {
    expect(freezeRefusal(d, 'frozen', b, others, staticBucket)).toBe(reason)
  })

  it('accepts a bundle without publication address on an instance without a static bucket', () => {
    expect(freezeRefusal(deck, 'frozen', { ...bundle, base: null }, others, false)).toBeNull()
  })

  it('moves a frozen deck to archived and an archived one to frozen', () => {
    expect(freezeRefusal({ ...deck, lifecycle: 'frozen' }, 'archived', bundle, others, true)).toBeNull()
    expect(freezeRefusal({ ...deck, lifecycle: 'archived' }, 'frozen', bundle, others, true)).toBeNull()
    expect(freezeRefusal({ ...deck, lifecycle: 'archived' }, 'archived', bundle, others, true)).toBe('already')
  })
})

describe('unfreezeRefusal', () => {
  it('unfreezes a frozen or an archived deck, and refuses a live one', () => {
    expect(unfreezeRefusal({ lifecycle: 'frozen' })).toBeNull()
    expect(unfreezeRefusal({ lifecycle: 'archived' })).toBeNull()
    expect(unfreezeRefusal({ lifecycle: 'live' })).toBe('not-frozen')
  })
})

describe('bundleNameClash', () => {
  it('takes the bundle, the slug and the alias of every other deck of the directory', () => {
    for (const name of ['notes-2026', 'notes', 'notes-alias'])
      expect(bundleNameClash(others, 'talk', name)).toBe('name-taken')
    expect(bundleNameClash(others, 'talk', 'talk-2026')).toBeNull()
  })

  it('takes the slug of a deck without frozenBundle as its bundle', () => {
    expect(bundleNameClash([{ slug: 'plain', alias: 'plain-alias' }], 'talk', 'plain')).toBe('name-taken')
  })

  it('lets a deck keep its own names', () => {
    expect(bundleNameClash([...others, { slug: 'talk', alias: 'talk', frozenBundle: 'talk-2026' }], 'talk', 'talk-2026')).toBeNull()
  })

  it('takes the names of a trashed deck, which a restore brings back into the directory', () => {
    const trashed: DirectoryEntryNames = { slug: 'old-talk', alias: 'old', frozenBundle: 'talk-2026' }
    expect(bundleNameClash([...others, trashed], 'talk', 'talk-2026')).toBe('name-taken')
  })
})
