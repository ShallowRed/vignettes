import { describe, expect, it } from 'vitest'
import { changedMeta } from '../../layers/studio/src/utils/deck-meta-changes'

const opened = { status: 'public' as const, project: 'client', alias: null, family: 'Conf', variantLabel: 'FR', supersededBy: null }

describe('changedMeta', () => {
  it('keeps the fields that changed, a cleared one as null, and leaves out the others', () => {
    expect(changedMeta(opened, { ...opened, project: 'autre', family: null })).toEqual({ project: 'autre', family: null })
  })

  it('gives no field when nothing changed', () => {
    expect(changedMeta(opened, { ...opened })).toEqual({})
  })
})
