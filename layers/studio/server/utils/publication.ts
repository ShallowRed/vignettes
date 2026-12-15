import type { H3Event } from 'h3'
import type { Actor } from './actor'
import type { PublicationProblem } from './reading-queue'
import { TOO_HEAVY_DECK } from '@vignettes/core/deck'
import { checkForPublication } from './deck-reading'

const TOO_HEAVY_REASON = 'it holds too many elements, or a text that the server takes too long to read. Lighten it, or split it into several decks'

function refusalSummary(problems: readonly PublicationProblem[]): string {
  return problems.map(problem => problem.code === TOO_HEAVY_DECK ? `too heavy: ${TOO_HEAVY_REASON}` : `${problem.code} line ${problem.line}`).join(', ')
}

/** Why the studio refuses the text, for a person who publishes from the command line. */
function refusalMessage(problems: readonly PublicationProblem[]): string {
  if (problems.some(problem => problem.code === TOO_HEAVY_DECK))
    return `The deck is too heavy to publish: ${TOO_HEAVY_REASON}`
  return `The deck holds ${problems.length === 1 ? 'an error' : `${problems.length} errors`} that block its publication: ${refusalSummary(problems)}`
}

/**
 * Refuses, with a 400 that lists its errors in `data.problems`, the publication
 * of a text that holds one or that the server cannot read (docs/decisions/0020).
 * The caller runs what it returns once the version is written: the first visit
 * then finds the slides read here.
 */
export async function assertPublishable(event: H3Event, raw: string, actor: Actor): Promise<() => void> {
  const { problems, published } = await checkForPublication(event, raw, actor)
  if (problems.length)
    throw createError({ statusCode: 400, statusMessage: refusalMessage(problems), data: { problems } })
  return published
}

/** The decks of a push whose text holds an error, which refuse the whole push. */
export class PublicationRefusedError extends Error {
  constructor(readonly problems: Readonly<Record<string, PublicationProblem[]>>) {
    super(`Decks hold errors that block their publication: ${Object.entries(problems).map(([slug, list]) => `${slug} (${refusalSummary(list)})`).join('; ')}`)
    this.name = 'PublicationRefusedError'
  }
}
