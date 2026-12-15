import { DECK_HIGHLIGHT, DECK_HIGHLIGHT_ALIAS } from '@vignettes/nuxt/build/highlight'
import { beforeAll, describe, expect, it, vi } from 'vitest'

// The studio and the documentation site render the same decks: each declares
// the deck modules and the highlighting of a deck in its own nuxt.config.ts.

interface HostConfig {
  modules: string[]
  alias: Record<string, string>
  mdc: { highlight: Record<string, unknown> }
}

let studio: HostConfig
let site: HostConfig

beforeAll(async () => {
  vi.stubGlobal('defineNuxtConfig', (config: HostConfig) => config)
  studio = (await import('../../nuxt.config')).default as HostConfig
  site = (await import('../../site/nuxt.config')).default as HostConfig
})

describe('the hosts of a deck', () => {
  it('install the same deck modules', () => {
    const deckModules = (host: HostConfig) => host.modules.filter(name => name.startsWith('@vignettes/'))
    expect(deckModules(site)).toEqual(deckModules(studio))
  })

  it('highlight the code blocks of a deck with the same themes, languages and engine', () => {
    for (const host of [studio, site]) {
      expect(host.mdc.highlight).toMatchObject(DECK_HIGHLIGHT)
      expect(host.alias).toMatchObject(DECK_HIGHLIGHT_ALIAS)
    }
  })
})
