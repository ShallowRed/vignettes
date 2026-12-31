import type { MediaRefusal } from '@vignettes/core/media'
import { weightLabel } from '#shared/spaces'
import { DECK_LIMIT_REFUSAL, FOLDER_LIMIT_REFUSAL, TEXT_LIMIT_REFUSAL } from '@vignettes/core/deck'
import { SpaceLimitError } from '../db/ports'

/**
 * Awaits an addition to the space, and answers a request that would take the
 * space past one of its limits: 400 for a deck, a folder or a text, 413 for an
 * image, with the limit in `data` for the studio to word. A 409 would tell a client that the address
 * of the deck is taken. The functions that give a store to the routes
 * (`sources.ts`, `useDraftStore`) call it, so no route handles the refusal.
 */
export async function withinSpaceLimits<T>(addition: Promise<T>): Promise<T> {
  try {
    return await addition
  }
  catch (error) {
    if (!(error instanceof SpaceLimitError))
      throw error
    const { kind, limit } = error
    if (kind === 'folders') {
      throw createError({
        statusCode: 400,
        statusMessage: `The space reaches its limit of ${limit} folders, trash included: an owner makes room by deleting a folder permanently`,
        data: { reason: FOLDER_LIMIT_REFUSAL, limit },
      })
    }
    if (kind === 'texts') {
      throw createError({
        statusCode: 400,
        statusMessage: `The space reaches its limit of ${weightLabel(limit, 'en')} of text, history and trash included: an owner makes room by deleting a deck permanently`,
        data: { reason: TEXT_LIMIT_REFUSAL, limit },
      })
    }
    throw kind === 'decks'
      ? createError({
          statusCode: 400,
          statusMessage: `The space reaches its limit of ${limit} decks, trash included: an owner makes room by deleting a deck permanently`,
          data: { reason: DECK_LIMIT_REFUSAL, limit },
        })
      : createError({
          statusCode: 413,
          statusMessage: kind === 'media'
            ? `The image would take the space past its limit of ${weightLabel(limit, 'en')} of images`
            : 'The space still stores the images of recently deleted decks: there will be room in about ten days',
          data: { reason: (kind === 'media' ? 'space-full' : 'space-storage-full') satisfies MediaRefusal, limit },
        })
  }
}
