import { blockingProblems, checkDeck, problemCode } from '@vignettes/core/deck'

/** An error that blocks a publication, by its code and its place, without the text of the deck. */
export interface PublicationProblem {
  code: string
  line: number
  column: number
}

/** The errors of a text that block its publication, empty when it may be published (docs/decisions/0020). */
export function publicationRefusal(raw: string): PublicationProblem[] {
  return blockingProblems(checkDeck(raw)).map(problem => ({ code: problemCode(problem), line: problem.line, column: problem.column }))
}

function refusalSummary(problems: readonly PublicationProblem[]): string {
  return problems.map(problem => `${problem.code} line ${problem.line}`).join(', ')
}

/** Refuses, with a 400 that lists its errors in `data.problems`, the publication of a text that holds one. */
export function assertPublishable(raw: string): void {
  const problems = publicationRefusal(raw)
  if (problems.length) {
    throw createError({
      statusCode: 400,
      statusMessage: `The deck holds ${problems.length === 1 ? 'an error' : `${problems.length} errors`} that block its publication: ${refusalSummary(problems)}`,
      data: { problems },
    })
  }
}

/** The decks of a push whose text holds an error, which refuse the whole push. */
export class PublicationRefusedError extends Error {
  constructor(readonly problems: Readonly<Record<string, PublicationProblem[]>>) {
    super(`Decks hold errors that block their publication: ${Object.entries(problems).map(([slug, list]) => `${slug} (${refusalSummary(list)})`).join('; ')}`)
    this.name = 'PublicationRefusedError'
  }
}
