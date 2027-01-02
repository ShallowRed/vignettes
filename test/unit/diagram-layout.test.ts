import { describe, expect, it } from 'vitest'
import { labelLines, rankedLayout } from '../../packages/schemas/src/runtime/diagram-layout.ts'

describe('rankedLayout', () => {
  it('places every card, a card without a name included, and ranks the arrows between named cards', () => {
    const card = { width: 100, height: 40 }
    const layout = rankedLayout(
      [{ ...card, id: '' }, { ...card, id: 'a' }, { ...card, id: 'b' }, { ...card }, { ...card, id: 'a' }],
      [{ from: 'a', to: 'b' }, { from: '', to: 'a' }, { from: 'a', to: 'zz' }],
      'LR',
    )
    expect(layout.corners).toHaveLength(5)
    expect(layout.corners[1]!.left).toBeLessThan(layout.corners[2]!.left)
    expect(layout.width).toBeGreaterThan(0)
  })

  it('keeps between two cards the place of the label of their arrow', () => {
    const card = { width: 100, height: 40 }
    const label = { width: 160, height: 24 }
    const { corners, places } = rankedLayout(
      [{ ...card, id: 'a' }, { ...card, id: 'b' }],
      [{ from: 'a', to: 'b', label }, { from: 'b', to: 'zz', label }],
      'LR',
    )
    expect(places[0]![0]).toBeGreaterThanOrEqual(corners[0]!.left + 100 + 80)
    expect(places[0]![0]).toBeLessThanOrEqual(corners[1]!.left - 80)
    expect(places[1]).toBeUndefined()
  })
})

describe('labelLines', () => {
  const widthOf = (text: string) => text.length

  it('keeps a label on one line while it has the room', () => {
    expect(labelLines('dépose sa demande', 17, widthOf)).toEqual(['dépose sa demande'])
  })

  it('breaks a longer label between its words, and leaves a long word whole', () => {
    expect(labelLines('dépose sa demande', 10, widthOf)).toEqual(['dépose sa', 'demande'])
    expect(labelLines('transmet le dossier', 5, widthOf)).toEqual(['transmet', 'le', 'dossier'])
  })
})
