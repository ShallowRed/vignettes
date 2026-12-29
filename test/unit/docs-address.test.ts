import { docsAddress, helpAddress } from '@vignettes/editor/docs-address'
import { describe, expect, it } from 'vitest'
import { presentationAddress } from '../../layers/studio/src/utils/presentation-address'

describe('docsAddress', () => {
  it('reads a path under the help address of the instance, with or without its trailing slash', () => {
    expect(docsAddress('/reference/components#quote', 'https://docs.example.com', 'fr')).toBe('https://docs.example.com/reference/components#quote')
    expect(docsAddress('/reference/components#quote', 'https://example.com/docs/', 'en')).toBe('https://example.com/docs/reference/components#quote')
    expect(docsAddress('/reference/components#quote', 'https://example.com/docs', 'fr')).toBe('https://example.com/docs/reference/components#quote')
  })

  it('writes the language of the interface in place of `{lang}` in the help address', () => {
    expect(docsAddress('/reference/components#quote', 'https://vignettes.io/{lang}/docs', 'en')).toBe('https://vignettes.io/en/docs/reference/components#quote')
    expect(docsAddress('/', 'https://vignettes.io/{lang}/docs', 'fr')).toBe('https://vignettes.io/fr/docs/')
    expect(helpAddress('https://vignettes.io/{lang}/docs', 'en')).toBe('https://vignettes.io/en/docs')
    expect(helpAddress('https://vignettes.io/docs', 'en')).toBe('https://vignettes.io/docs')
  })

  it('keeps a full address, and gives none for a path when the instance has no help address', () => {
    expect(docsAddress('https://tenant.example.com/cover', '', 'fr')).toBe('https://tenant.example.com/cover')
    expect(docsAddress('/reference/components#quote', '', 'fr')).toBeUndefined()
    expect(docsAddress(undefined, 'https://docs.example.com', 'fr')).toBeUndefined()
  })
})

describe('presentationAddress', () => {
  it('gives the home page of the documentation site, and none for a help address of another form', () => {
    expect(presentationAddress('https://vignettes.io/{lang}/docs', 'en')).toBe('https://vignettes.io/en')
    expect(presentationAddress('https://vignettes.io/fr/docs/', 'en')).toBe('https://vignettes.io/fr')
    for (const address of ['', 'https://aide.example.org/vignettes'])
      expect(presentationAddress(address, 'fr'), address).toBeUndefined()
  })
})
