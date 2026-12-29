/**
 * The origins of an instance that serves its decks apart from the studio, so
 * that a script of a deck page never runs with a session of the studio. Without
 * `decks`, and in a frozen bundle, one origin serves everything. A value that is
 * not an address reads `null`.
 */
export interface Origins {
  studio?: string | null
  decks?: string | null
}

/** The origin of an address; null when the value is none. */
export function originOf(value: string | undefined): string | null | undefined {
  if (!value?.trim())
    return undefined
  try {
    return new URL(value.trim()).origin
  }
  catch {
    return null
  }
}

/** The origins that the settings name; a frozen bundle has none. */
export function readOrigins(env: Record<string, string | undefined>, bundle: { enabled: boolean }): Origins {
  if (bundle.enabled)
    return {}
  return { studio: originOf(env.NUXT_STUDIO_URL), decks: originOf(env.NUXT_PUBLIC_DECKS_URL) }
}
