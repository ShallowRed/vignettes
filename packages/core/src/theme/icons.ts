import { normalizeIconName } from '../deck/components.ts'
import { getThemeTokens, isKnownTheme, themeLineage } from './tokens.ts'

let iconFallbackTheme: string | undefined

/**
 * Name the theme whose icon collections stand for those of a theme this
 * registry does not know; without a name, the icons of such a theme stay
 * unrestricted. A component reads the setting when it draws: a host sets it
 * before it mounts a deck.
 */
export function setIconFallbackTheme(name?: string): void {
  iconFallbackTheme = name
}

/**
 * The icon collections (Iconify prefixes) the common components draw in a deck
 * of `themeName`: the `icons` of the first theme of its lineage that declares
 * some, and an empty list when none does. A theme this registry does not know
 * takes those of the theme {@link setIconFallbackTheme} names, or `undefined`,
 * which leaves its icons unrestricted.
 */
export function themeIconCollections(themeName?: string): string[] | undefined {
  if (!themeName)
    return undefined
  const judged = isKnownTheme(themeName) ? themeName : iconFallbackTheme
  if (!judged || !isKnownTheme(judged))
    return undefined
  for (const theme of themeLineage(judged)) {
    const icons = getThemeTokens(theme)?.icons
    if (icons)
      return icons
  }
  return []
}

/**
 * The collection an icon name cites: its Iconify prefix, or `undefined` for a
 * name without one. `name` takes the Iconify form (`ri:home-line`) or the
 * class form of Remix (`ri-home-line`), whose first hyphen separates the prefix.
 */
export function iconCollection(name: string): string | undefined {
  const icon = normalizeIconName(name)
  const separator = icon.indexOf(':')
  return separator > 0 ? icon.slice(0, separator) : undefined
}

/**
 * The Iconify name a common component draws for `name` in a deck of
 * `themeName`, or `undefined` when its collection, read by {@link iconCollection},
 * is not one of the theme's.
 */
export function themeIconName(name: string, themeName?: string): string | undefined {
  const icon = normalizeIconName(name)
  const collections = themeIconCollections(themeName)
  if (!collections)
    return icon
  const collection = iconCollection(icon)
  return collection && collections.includes(collection) ? icon : undefined
}
