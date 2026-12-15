import type { RevealApi } from 'reveal.js'

// Reveal names its arrows in English.
const ARROW_LABELS = { left: 'previous', right: 'next', up: 'up', down: 'down' } as const

/** Names the arrows of a Reveal deck in the language of the interface. */
export function labelRevealArrows(reveal: RevealApi, t: (key: string) => string) {
  for (const [direction, label] of Object.entries(ARROW_LABELS))
    reveal.getRevealElement()?.querySelector(`.controls .navigate-${direction}`)?.setAttribute('aria-label', t(`auth.viewer.controls.${label}`))
}
