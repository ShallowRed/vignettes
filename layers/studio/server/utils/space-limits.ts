import type { MediaRefusal } from '@vignettes/core/media'
import { weightLabel } from '#shared/spaces'
import { DECK_LIMIT_REFUSAL } from '@vignettes/core/deck'
import { SpaceLimitError } from '../db/ports'

/**
 * An addition that would take the space past one of its limits answers 400 for
 * a deck, 413 for an image, with the limit in `data` for the studio to word. A
 * 409 would tell a client that the address of the deck is taken. The functions
 * that give a store to the routes (`sources.ts`, `useDraftStore`) await each
 * addition here, so no route handles the refusal.
 */
async function within<T>(kind: SpaceLimitError['kind'], addition: Promise<T>, refusal: (limit: number) => Error): Promise<T> {
  try {
    return await addition
  }
  catch (error) {
    throw error instanceof SpaceLimitError && error.kind === kind ? refusal(error.limit) : error
  }
}

/** Awaits a write that may add a deck to the space. */
export function withinDeckLimit<T>(addition: Promise<T>): Promise<T> {
  return within('decks', addition, limit => createError({
    statusCode: 400,
    statusMessage: `The space reaches its limit of ${limit} decks, trash included: an owner makes room by deleting a deck permanently`,
    data: { reason: DECK_LIMIT_REFUSAL, limit },
  }))
}

/** Awaits the reservation of the room an image takes in the space. */
export function withinMediaLimit<T>(addition: Promise<T>): Promise<T> {
  return within('media', addition, limit => createError({
    statusCode: 413,
    statusMessage: `The image would take the space past its limit of ${weightLabel(limit, 'en')} of images`,
    data: { reason: 'space-full' satisfies MediaRefusal, limit },
  }))
}
