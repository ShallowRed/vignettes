import { describe, expect, it } from 'vitest'
import { readTrials } from '../../layers/studio/shared/trials'

describe('readTrials', () => {
  it('opens the features of the list that the variable names', () => {
    expect(readTrials('pptx-export, ui-themes')).toEqual(['ui-themes', 'pptx-export'])
    expect(readTrials('edit-on-slide,pptx-export')).toEqual(['edit-on-slide', 'pptx-export'])
  })

  it('opens nothing without the variable, and leaves out a name outside the list', () => {
    expect(readTrials(undefined)).toEqual([])
    expect(readTrials('')).toEqual([])
    expect(readTrials('retired-feature,pptx-export')).toEqual(['pptx-export'])
  })
})
