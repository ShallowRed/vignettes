import { describe, expect, it } from 'vitest'
import { studioEventData } from '../../layers/studio/shared/telemetry/events'
import { publicationRefusal } from '../../layers/studio/src/utils/publication-refusal'

// The error `$fetch` throws for an answer of the server.
const answered = (statusCode: number, data?: unknown) => Object.assign(new Error('refused'), { data: { statusCode, data } })

describe('publicationRefusal', () => {
  it('reads the errors of a refused publication as their number and one flag per code', () => {
    const refusal = publicationRefusal(answered(400, { problems: [
      { code: 'unclosed', line: 7, column: 0 },
      { code: 'unclosed', line: 9, column: 0 },
      { code: 'frontmatter', line: 1, column: 0 },
    ] }))
    expect(refusal).toEqual({ count: 3, tooHeavy: false, event: { unclosed: true, frontmatter: true } })
    expect(studioEventData('publication-refused', refusal!.event)).toEqual({ unclosed: true, frontmatter: true })
  })

  it('sends the code of a check of an extension as `extension`', () => {
    const refusal = publicationRefusal(answered(400, { problems: [{ code: 'chart-data', line: 1, column: 0 }] }))
    expect(refusal).toEqual({ count: 1, tooHeavy: false, event: { extension: true } })
    expect(studioEventData('publication-refused', refusal!.event)).toEqual({ extension: true })
  })

  it('tells a deck the server finds too heavy, and sends its code', () => {
    const refusal = publicationRefusal(answered(400, { problems: [{ code: 'deck-too-heavy', line: 1, column: 0 }] }))
    expect(refusal).toEqual({ count: 1, tooHeavy: true, event: { 'deck-too-heavy': true } })
    expect(studioEventData('publication-refused', refusal!.event)).toEqual({ 'deck-too-heavy': true })
  })

  it('reads any other failure as no refusal', () => {
    expect(publicationRefusal(answered(409, { conflict: true }))).toBeUndefined()
    expect(publicationRefusal(answered(400))).toBeUndefined()
    expect(publicationRefusal(new Error('offline'))).toBeUndefined()
    expect(publicationRefusal(null)).toBeUndefined()
  })
})

describe('the event publication-refused', () => {
  it('refuses a key outside the blocking codes', () => {
    expect(studioEventData('publication-refused', { 'unknown-component': true } as never)).toBeUndefined()
  })
})
