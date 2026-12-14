import { normalizeIconName } from '../deck/components.ts'
import { getThemeTokens, isKnownTheme, themeLineage } from './tokens.ts'

/**
 * The icon collections (Iconify prefixes) the common components draw in a deck
 * of `themeName`: the `icons` of the first theme of its lineage that declares
 * some, an empty list when none does, and `undefined` for a theme this
 * registry does not know, whose icons stay unrestricted.
 */
export function themeIconCollections(themeName?: string): string[] | undefined {
  if (!themeName || !isKnownTheme(themeName))
    return undefined
  for (const theme of themeLineage(themeName)) {
    const icons = getThemeTokens(theme)?.icons
    if (icons)
      return icons
  }
  return []
}

/**
 * The Iconify name a common component draws for `name` in a deck of
 * `themeName`, or `undefined` when its collection is not one of the theme's.
 * `name` takes the Iconify form (`ri:home-line`) or the class form of Remix
 * (`ri-home-line`), whose first hyphen separates the prefix.
 */
export function themeIconName(name: string, themeName?: string): string | undefined {
  const icon = normalizeIconName(name)
  const collections = themeIconCollections(themeName)
  if (!collections)
    return icon
  const separator = icon.indexOf(':')
  return separator > 0 && collections.includes(icon.slice(0, separator)) ? icon : undefined
}
