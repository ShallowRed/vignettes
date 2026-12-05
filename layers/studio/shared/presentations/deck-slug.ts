import { isDeckSlug } from '@vignettes/core/deck'
import { slugify } from '@vignettes/core/slugify'
import { z } from 'zod'

/** A deck slug in a request body: also the rule of an alias and of a frozen bundle name. */
export const DeckSlugSchema = z.string().refine(isDeckSlug, 'Invalid slug')

/** The deck slug a free text gives: lower case, accents and other signs dropped. */
export function slugifyDeck(value: string): string {
  return slugify(value, { lower: true, strict: true })
}
