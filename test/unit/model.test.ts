import { parserIdFor } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'

describe('parserIdFor', () => {
  it('selects the heading parser when requested', () => {
    expect(parserIdFor({ syntax: { split: 'heading' } })).toBe('heading')
  })

  it('reads the legacy root `parser` when `syntax.split` is absent', () => {
    expect(parserIdFor({ parser: 'heading' })).toBe('heading')
    expect(parserIdFor({ parser: 'heading', syntax: { split: 'separator' } })).toBe('separator')
  })

  it('defaults to the separator parser', () => {
    expect(parserIdFor({})).toBe('separator')
    expect(parserIdFor({ parser: undefined })).toBe('separator')
  })
})
