import { deckComponents, mediaSchemes } from '@vignettes/core/deck'

/** The components and the media schemes registered in this thread: a deck that writes another one loses it. */
export function deckFormat(): string {
  return [...deckComponents().map(component => component.name), ...mediaSchemes().map(scheme => `${scheme.name}:`)].sort().join(' ')
}
