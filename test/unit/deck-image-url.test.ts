import { describe, expect, it, vi } from 'vitest'
import { deckImageUrl } from '../../packages/nuxt/src/runtime/composables/useDeckImageUrl.ts'

vi.mock('#imports', () => ({}))

describe('deckImageUrl', () => {
  it('keeps an absolute path on a host served at the root', () => {
    expect(deckImageUrl('/images/x.svg', { baseURL: '/' })).toBe('/images/x.svg')
  })

  it('puts the base of a frozen bundle in front of an absolute path', () => {
    expect(deckImageUrl('/images/x.svg', { baseURL: '/frozen/x/' })).toBe('/frozen/x/images/x.svg')
    expect(deckImageUrl('/images/x.svg', { baseURL: '/frozen/x' })).toBe('/frozen/x/images/x.svg')
  })

  it('keeps a path that already holds the base', () => {
    expect(deckImageUrl('/frozen/x/images/x.svg', { baseURL: '/frozen/x/' })).toBe('/frozen/x/images/x.svg')
  })

  it('keeps an address of another site and a relative path', () => {
    for (const src of ['https://example.org/x.png', '//example.org/x.png', './x.png', 'data:image/png;base64,AA=='])
      expect(deckImageUrl(src, { baseURL: '/frozen/x/' })).toBe(src)
  })
})
