import { describe, expect, it } from 'vitest'
import { roundedPath } from '../../packages/schemas/src/runtime/diagram-route.ts'

describe('roundedPath', () => {
  it('rounds a corner by the radius, on each run it joins', () => {
    expect(roundedPath([[0, 0], [100, 0], [100, 80]], 14))
      .toBe('M 0 0 L 86 0 Q 100 0 100 14 L 100 80')
  })

  it('gives two corners half of the short run they share', () => {
    expect(roundedPath([[0, 0], [50, 0], [50, 10], [100, 10]], 14))
      .toBe('M 0 0 L 45 0 Q 50 0 50 5 L 50 5 Q 50 10 55 10 L 100 10')
  })

  it('draws a straight line between two cards of the same row', () => {
    expect(roundedPath([[0, 20], [50, 20], [50, 20], [100, 20]], 14))
      .toBe('M 0 20 L 36 20 Q 50 20 64 20 L 100 20')
  })
})
