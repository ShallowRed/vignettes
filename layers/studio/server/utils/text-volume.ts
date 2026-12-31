import type { Actor } from './actor'
import { Buffer } from 'node:buffer'
import { TEXT_VOLUME_REFUSAL } from '@vignettes/core/deck'
import { isContentToken } from './content-token'
import { hitRateLimit } from './rate-limit'

/**
 * The text an account may write in `TEXT_WINDOW_MS`: two hundred decks of
 * `MAX_DECK_LENGTH`. The import of a folder of decks stays under it, and
 * `MAX_JSON_BODY_BYTES` keeps any single request far below.
 */
export const MAX_TEXT_BYTES = 20_000_000
export const TEXT_WINDOW_MS = 10 * 60 * 1000
/** What a shorter text counts for: each one adds a row that the history lists. */
export const MIN_TEXT_BYTES = 10_000

/**
 * Counts a text that the account is about to save, restore, publish or keep as
 * a snapshot; throws 429 past the volume of the window, before anything is
 * written. A new deck and a copy are not counted: the limit of decks bounds
 * them, in a space that has one. The content token of the operator has no
 * limit.
 */
export function countText(actor: Actor, raw: string): void {
  if (isContentToken(actor))
    return
  const weight = Math.max(MIN_TEXT_BYTES, Buffer.byteLength(raw))
  if (!hitRateLimit(`text:${actor.id ?? actor.login}`, MAX_TEXT_BYTES, TEXT_WINDOW_MS, Date.now(), weight))
    throw createError({ statusCode: 429, statusMessage: 'Too much text written in a short time, try again later', data: { reason: TEXT_VOLUME_REFUSAL } })
}
