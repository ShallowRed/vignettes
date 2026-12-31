import { describe, expect, it } from 'vitest'
import { creationRefusalMessage, lifecycleActions, lifecycleRefusalMessage, settingsRefusalMessage, textRefusalMessage } from '../../layers/studio/src/utils/deck-lifecycle-actions'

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

describe('lifecycleRefusalMessage', () => {
  const t = ((key: string) => `sentence of ${key}`) as Parameters<typeof lifecycleRefusalMessage>[2]

  it('reads a lifecycle refusal as the sentence of its code', () => {
    const error = { statusCode: 409, data: { statusCode: 409, statusMessage: 'demo: no bundle', data: { reason: 'no-bundle' } } }
    expect(lifecycleRefusalMessage(error, 'Save failed', t)).toBe('sentence of catalog.lifecycle.refusals.no-bundle')
  })

  it('keeps the server message for a reason outside the lifecycle refusals', () => {
    const error = { data: { statusMessage: 'Too large', data: { reason: 'too-large' } } }
    expect(lifecycleRefusalMessage(error, 'Save failed', t)).toBe('Too large')
  })

  it('falls back when the request got no answer', () => {
    expect(lifecycleRefusalMessage({ message: 'Failed to fetch' }, 'Save failed', t)).toBe('Save failed')
  })
})

describe('settingsRefusalMessage', () => {
  it('reads the refusal of a space that does not publish as its sentence, and any other as the lifecycle does', () => {
    const refused = (reason: string) => settingsRefusalMessage({ data: { statusMessage: 'Refused', data: { reason } } }, 'Save failed', key => `sentence of ${key}`)
    expect(refused('space-private')).toBe('sentence of deck.meta.spacePrivate')
    expect(refused('no-bundle')).toBe('sentence of catalog.lifecycle.refusals.no-bundle')
    expect(refused('other')).toBe('Refused')
  })
})

describe('creationRefusalMessage', () => {
  it('gives the limit of decks, of folders or of texts of the space, or the message of the server', () => {
    const refused = (data?: unknown) => creationRefusalMessage({ data: { statusMessage: 'Refused', data } }, 'Creation failed', (key, named) => `sentence of ${key} ${JSON.stringify(named ?? {})}`, 'en')
    expect(refused({ reason: 'deck-limit', limit: 100 })).toBe('sentence of catalog.form.deckLimit {"limit":100}')
    expect(refused({ reason: 'folder-limit', limit: 100 })).toBe('sentence of catalog.form.folderLimit {"limit":100}')
    expect(refused({ reason: 'text-limit', limit: 100 * 1024 ** 2 })).toBe('sentence of catalog.form.textLimit {"limit":"100 MB"}')
    expect(refused()).toBe('Refused')
  })
})

describe('textRefusalMessage', () => {
  it('tells an account that wrote too much text to wait, names the limit of the space, or gives the message of the server', () => {
    const refused = (data?: unknown, unsaved?: boolean) => textRefusalMessage({ data: { statusMessage: 'Refused', data } }, 'Save failed', key => `sentence of ${key}`, 'en', { unsaved })
    expect(refused({ reason: 'text-volume' })).toBe('sentence of editor.save.tooMuchText')
    expect(refused({ reason: 'text-volume' }, true)).toBe('sentence of editor.save.tooMuchTextUnsaved')
    expect(refused({ reason: 'text-limit', limit: 1 })).toBe('sentence of catalog.form.textLimit')
    expect(refused()).toBe('Refused')
  })
})
