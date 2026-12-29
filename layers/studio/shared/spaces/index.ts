/**
 * The space that the migration of the spaces created, which holds the decks an
 * instance had before. Its rooms and its files keep the names they had then, so
 * that an open tab keeps saving and no object of the bucket moves.
 */
export { FIRST_SPACE } from '@vignettes/core/deck'

/** The `data.reason` of a refusal in a space that the operator suspended. */
export const SPACE_SUSPENDED = 'space-suspended'

/** What the space of a team holds at most, until the operator changes it: 300 decks, and 1 GB of images. */
export const TEAM_LIMITS = { deckLimit: 300, mediaLimitBytes: 1024 ** 3 }

/** A weight as people read it, in megabytes or in gigabytes of 1024 megabytes: 200 MB, 1 GB. */
export function weightLabel(bytes: number, locale: string): string {
  const [unit, weight] = bytes < 1024 ** 3 ? ['megabyte', 1024 ** 2] as const : ['gigabyte', 1024 ** 3] as const
  return new Intl.NumberFormat(locale, { style: 'unit', unit, maximumFractionDigits: 1 }).format(bytes / weight)
}
