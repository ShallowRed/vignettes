import { describe, expect, it } from 'vitest'
import { DeckMetaPatchSchema, SESSION_META_FIELDS, TOKEN_META_FIELDS } from '../../layers/studio/shared/presentations/requests'

describe('the deck fields open to a personal token', () => {
  it('splits the settings of a deck between a token and a session, each one once', () => {
    const fields = [...TOKEN_META_FIELDS, ...SESSION_META_FIELDS]
    expect(new Set(fields).size).toBe(fields.length)
    expect(fields.sort()).toEqual(Object.keys(DeckMetaPatchSchema.shape).sort())
  })
})
