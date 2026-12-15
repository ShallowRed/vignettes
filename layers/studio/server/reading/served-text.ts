import { resolveDeck } from '@vignettes/core/deck'

/**
 * The text that the deck routes serve for a published version. The check of a
 * publication reads this text too, so the first visit finds its slides.
 */
export function servedText(stub: string, headerValues?: Record<string, string>): string {
  return resolveDeck({ stub, headerValues }).content
}
