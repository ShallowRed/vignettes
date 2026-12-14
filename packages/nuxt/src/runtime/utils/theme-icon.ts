import type { ComputedRef } from 'vue'
import { deckThemeName, themeIconName } from '@vignettes/core/theme'
import { computed, inject } from 'vue'
import { DECK_METADATA } from '../config/injection-keys.ts'

/**
 * The Iconify name a component of a slide draws for `name`: none when the
 * name is empty or names a collection outside those of the theme of the deck.
 * A component rendered outside a deck takes the default theme. Call it in
 * `setup`, where `inject` reads the deck.
 */
export function useThemeIcon(name: () => string | undefined): ComputedRef<string | undefined> {
  const metadata = inject(DECK_METADATA, undefined)
  return computed(() => {
    const value = name()
    return value ? themeIconName(value, deckThemeName(metadata?.value ?? {})) : undefined
  })
}
