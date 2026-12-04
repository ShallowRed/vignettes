import { describe, expect, it } from 'vitest'
import { lifecycleActions } from '../../layers/studio/src/utils/deck-lifecycle-actions'

describe('lifecycleActions', () => {
  it('offers the freeze and the archiving of a live deck that has an alias', () => {
    expect(lifecycleActions({ lifecycle: 'live', alias: 'demo' }, true)).toEqual(['freeze', 'archive'])
  })

  it('offers nothing for a live deck without an alias, which /p/ cannot reach', () => {
    expect(lifecycleActions({ lifecycle: 'live' }, true)).toEqual([])
  })

  it('reads a deck without a lifecycle as live', () => {
    expect(lifecycleActions({ alias: 'demo' }, true)).toEqual(['freeze', 'archive'])
  })

  it('offers the archiving and the unfreeze of a frozen deck', () => {
    expect(lifecycleActions({ lifecycle: 'frozen', alias: 'demo' }, true)).toEqual(['archive', 'unfreeze'])
  })

  it('offers the unfreeze of an archived deck', () => {
    expect(lifecycleActions({ lifecycle: 'archived', alias: 'demo' }, true)).toEqual(['unfreeze'])
  })

  it('offers nothing to an account that does not manage the catalog', () => {
    for (const lifecycle of ['live', 'frozen', 'archived'] as const)
      expect(lifecycleActions({ lifecycle, alias: 'demo' }, false)).toEqual([])
  })
})
