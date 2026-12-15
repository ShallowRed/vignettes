import { describe, expect, it, vi } from 'vitest'
import { deckImageUrl } from '../../packages/nuxt/src/runtime/composables/useDeckImageUrl.ts'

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

  it('takes the address the host resolves as it is, on either base', () => {
    const resolve = (src: string) => src === '/media/x.png' ? 'blob:https://example.org/1' : undefined
    for (const baseURL of ['/', '/frozen/x/'])
      expect(deckImageUrl('/media/x.png', { baseURL, resolve })).toBe('blob:https://example.org/1')
  })

  it('keeps the address of a source the host leaves unresolved', () => {
    const resolve = () => undefined
    expect(deckImageUrl('/images/x.svg', { resolve })).toBe('/images/x.svg')
    expect(deckImageUrl('/images/x.svg', { baseURL: '/frozen/x/', resolve })).toBe('/frozen/x/images/x.svg')
  })

  it('returns a source that is not a string as it is, without calling the resolver', () => {
    const resolve = vi.fn(() => 'blob:https://example.org/1')
    for (const src of [undefined, 3, true])
      expect(deckImageUrl(src, { baseURL: '/frozen/x/', resolve })).toBe(src)
    expect(resolve).not.toHaveBeenCalled()
  })
})
