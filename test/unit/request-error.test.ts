import { describe, expect, it } from 'vitest'
import { requestErrorMessage } from '../../layers/studio/src/utils/request-error'

describe('requestErrorMessage', () => {
  it('reads the server message from the body when HTTP/2 left the status text empty', () => {
    const error = { statusCode: 404, statusMessage: '', data: { statusCode: 404, statusMessage: 'Unknown user', message: 'Unknown user' } }
    expect(requestErrorMessage(error, 'Save failed')).toBe('Unknown user')
  })

  it('falls back when the request got no answer', () => {
    expect(requestErrorMessage({ message: 'Failed to fetch' }, 'Save failed')).toBe('Save failed')
  })

  it('reads a lifecycle refusal as the sentence the caller gives its code', () => {
    const error = { statusCode: 409, data: { statusCode: 409, statusMessage: 'demo: no bundle', data: { reason: 'no-bundle' } } }
    expect(requestErrorMessage(error, 'Save failed', reason => `sentence of ${reason}`)).toBe('sentence of no-bundle')
    expect(requestErrorMessage(error, 'Save failed')).toBe('demo: no bundle')
  })

  it('keeps the server message for a reason outside the lifecycle refusals', () => {
    const error = { data: { statusMessage: 'Too large', data: { reason: 'too-large' } } }
    expect(requestErrorMessage(error, 'Save failed', reason => `sentence of ${reason}`)).toBe('Too large')
  })
})
