import type { DiscoveredTheme, ThemeManifest } from '@vignettes/nuxt/build/theme-registry'
import { iconCollection, setIconFallbackTheme, setThemeRegistry, themeIconCollections, themeIconName } from '@vignettes/core/theme'
import { BUNDLED_ICON_COLLECTIONS, iconCollectionProblems, manifestTokens } from '@vignettes/nuxt/build/theme-registry'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  setThemeRegistry(null)
  setIconFallbackTheme()
  vi.unstubAllGlobals()
})

describe('collections of a theme', () => {
  it('takes the icons of the nearest theme of the lineage that declares some', () => {
    setThemeRegistry({
      tokens: {
        brand: { name: 'brand', icons: ['ri', 'fluent'] },
        team: { name: 'team', extends: 'brand' },
        squad: { name: 'squad', extends: 'team', icons: ['fluent'] },
        bare: { name: 'bare' },
      },
    })
    expect(themeIconCollections('team')).toEqual(['ri', 'fluent'])
    expect(themeIconCollections('squad')).toEqual(['fluent'])
    expect(themeIconCollections('bare')).toEqual([])
    expect(themeIconCollections('unknown-theme')).toBeUndefined()
  })

  it('accepts the icons of the theme of the deck, on the registry of the application', () => {
    expect(themeIconCollections('dsfr')).toEqual(['ri'])
    expect(themeIconName('ri:home-line', 'dsfr')).toBe('ri:home-line')
    expect(themeIconName('home', 'dsfr')).toBeUndefined()
    expect(themeIconName('fluent:home-24-regular', 'dsfr')).toBeUndefined()
    expect(themeIconName('ri-home-line', 'minimal')).toBe('ri:home-line')
    expect(themeIconName('fluent:home-24-regular', 'unknown-theme')).toBe('fluent:home-24-regular')
  })

  it('gives an unknown theme the collections of the fallback theme a host names', () => {
    setThemeRegistry({ tokens: { brand: { name: 'brand', icons: ['fluent'] } } })
    expect(themeIconCollections('unknown-theme')).toBeUndefined()

    setIconFallbackTheme('dsfr')
    expect(themeIconCollections('unknown-theme')).toEqual(['ri'])
    expect(themeIconName('ri:home-line', 'unknown-theme')).toBe('ri:home-line')
    expect(themeIconName('fluent:home-24-regular', 'unknown-theme')).toBeUndefined()
    expect(themeIconCollections('brand')).toEqual(['fluent'])

    setIconFallbackTheme('other-unknown-theme')
    expect(themeIconCollections('unknown-theme')).toBeUndefined()
    expect(themeIconName('fluent:home-24-regular', 'unknown-theme')).toBe('fluent:home-24-regular')

    setIconFallbackTheme()
    expect(themeIconCollections('unknown-theme')).toBeUndefined()
  })

  it('reads the first hyphen of a name without a colon as the separator of the Remix class form', () => {
    expect([iconCollection('ri:home-line'), iconCollection('ri-home-line'), iconCollection('home'), iconCollection(':home')]).toEqual(['ri', 'ri', undefined, undefined])
    setThemeRegistry({ tokens: { brand: { name: 'brand', icons: ['fluent'] } } })
    expect(themeIconName('fluent-emoji-x', 'brand')).toBe('fluent:emoji-x')
    expect(themeIconName('fluent:home-24-regular', 'brand')).toBe('fluent:home-24-regular')
    expect(themeIconName('ri:home-line', 'brand')).toBeUndefined()
  })
})

describe('icons of a theme manifest', () => {
  const discovered = (manifest: ThemeManifest): DiscoveredTheme => ({ name: manifest.name, dir: '', entry: '', manifest, source: 'content' })

  it('keeps a list of bundled collections and leaves out any other value', () => {
    expect(manifestTokens({ name: 'brand', icons: ['ri', 'fluent'] }).icons).toEqual(['ri', 'fluent'])
    expect(manifestTokens({ name: 'brand', icons: [] }).icons).toEqual([])
    expect(manifestTokens({ name: 'brand', icons: ['mdi'] }).icons).toBeUndefined()
    expect(manifestTokens({ name: 'brand', icons: 'ri' as unknown as string[] }).icons).toBeUndefined()
  })

  it('reports the themes whose icons name another collection or are not a list', () => {
    const problems = iconCollectionProblems([
      discovered({ name: 'good', icons: ['ri'] }),
      discovered({ name: 'none' }),
      discovered({ name: 'other', icons: ['mdi'] }),
      discovered({ name: 'string', icons: 'ri' as unknown as string[] }),
    ])
    expect(problems).toHaveLength(2)
    expect(problems[0]).toMatch(/^other: /)
    expect(problems[1]).toMatch(/^string: /)
  })

  it('bundles the collections a theme may name and requests no icon from the public Iconify API', async () => {
    vi.stubGlobal('defineNuxtConfig', (config: unknown) => config)
    const { default: config } = await import('../../nuxt.config')
    const icon = config.icon as { fallbackToApi: boolean, serverBundle: { collections: string[] } }
    expect(icon.fallbackToApi).toBe(false)
    expect(icon.serverBundle.collections).toEqual(expect.arrayContaining([...BUNDLED_ICON_COLLECTIONS]))
  })
})
