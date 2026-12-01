import type { StudioEventData } from '#shared/telemetry/events'
import { BLOCKING_CODES } from '@vignettes/core/deck'

/**
 * The errors of a publication the server refused (400 with `data.problems`,
 * docs/decisions/0020): their number, and the data of `publication-refused`,
 * one flag per code, without the deck. `undefined` for any other failure.
 */
export function publicationRefusal(error: unknown): { count: number, event: StudioEventData<'publication-refused'> } | undefined {
  const answer = (error as { data?: { statusCode?: unknown, data?: { problems?: unknown } } } | null)?.data
  const problems = answer?.data?.problems
  if (answer?.statusCode !== 400 || !Array.isArray(problems) || !problems.length)
    return undefined
  const codes = problems.map(problem => (problem as { code?: unknown })?.code).filter((code): code is string => typeof code === 'string' && BLOCKING_CODES.includes(code))
  return { count: problems.length, event: Object.fromEntries(codes.map(code => [code, true])) }
}
