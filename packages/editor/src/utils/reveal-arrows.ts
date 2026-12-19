import type { RevealApi } from 'reveal.js'

/** The key of the message that names each arrow of a Reveal deck, whose own labels are in English. */
export const REVEAL_ARROW_KEYS = {
  left: 'editor.preview.arrows.previous',
  right: 'editor.preview.arrows.next',
  up: 'editor.preview.arrows.up',
  down: 'editor.preview.arrows.down',
} as const

/** Names the arrows of a Reveal deck in the language of the interface. */
export function labelRevealArrows(reveal: RevealApi, t: (key: string) => string) {
  for (const [direction, key] of Object.entries(REVEAL_ARROW_KEYS))
    reveal.getRevealElement()?.querySelector(`.controls .navigate-${direction}`)?.setAttribute('aria-label', t(key))
}
