import type { StudioEventData } from '#shared/telemetry/events'
import { refusalEventName } from '#shared/telemetry/events'
import { TOO_HEAVY_DECK } from '@vignettes/core/deck'

/**
 * The errors of a publication the server refused (400 with `data.problems`,
 * docs/decisions/0020): their number, whether the server found the deck too
 * heavy, which the list of problems of the editor cannot show, and the data of
 * `publication-refused`, one flag per `refusalEventName`, without the deck.
 * `undefined` for any other failure.
 */
export function publicationRefusal(error: unknown): { count: number, tooHeavy: boolean, event: StudioEventData<'publication-refused'> } | undefined {
  const answer = (error as { data?: { statusCode?: unknown, data?: { problems?: unknown } } } | null)?.data
  const problems = answer?.data?.problems
  if (answer?.statusCode !== 400 || !Array.isArray(problems) || !problems.length)
    return undefined
  const codes = problems.map(problem => (problem as { code?: unknown })?.code).filter(code => typeof code === 'string')
  return { count: problems.length, tooHeavy: codes.includes(TOO_HEAVY_DECK), event: Object.fromEntries(codes.map(code => [refusalEventName(code), true])) }
}
