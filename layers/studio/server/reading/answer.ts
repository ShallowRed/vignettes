import type { ReadingAnswer, ReadingKind, ReadingRequest, ReadingResults } from '../utils/reading-queue'
import { blockingProblems, checkDeck, parserIdFor, problemCode, slideRanges, slowParagraph, splitFrontmatter } from '@vignettes/core/deck'
import { forgetParsedSlides, readPresentationText } from '@vignettes/nuxt/presentation-data'
import { readTitleSlide } from '../../shared/presentations/title-slide'
import { measureSlides } from './measure-slides'
import { servedText } from './served-text'

type Limits = ReadingRequest['limits']

/** The slides of the text pass a limit: the text itself may be right. */
class OverLimitError extends Error {}

async function present(raw: string, limits: Limits): Promise<ReadingResults['present']> {
  const start = performance.now()
  const reading = await readPresentationText(raw)
  const { nodes, depth } = measureSlides(reading.slides)
  if (nodes > limits.nodes)
    throw new OverLimitError('nodes')
  // The server could not receive a tree this deep, nor Vue draw it.
  if (depth > limits.depth)
    throw new OverLimitError('depth')
  return { reading, nodes, ms: performance.now() - start }
}

const READERS: { [K in ReadingKind]: (raw: string, limits: Limits) => Promise<ReadingResults[K]> } = {
  present,
  async check(raw, limits) {
    const problems = blockingProblems(checkDeck(raw)).map(problem => ({ code: problemCode(problem), line: problem.line, column: problem.column }))
    return problems.length ? { problems } : { problems, present: await present(servedText(raw), limits) }
  },
  async outline(raw) {
    return { slideCount: slideRanges(raw, parserIdFor(splitFrontmatter(raw).data)).length, titleSlide: readTitleSlide(raw) }
  },
}

/** Answers a reading: its result, or why the text cannot be read. */
export async function answerTo({ id, kind, raw, limits }: ReadingRequest): Promise<ReadingAnswer> {
  try {
    return { id, result: await READERS[kind](raw, limits) }
  }
  catch (error) {
    // A nesting that exhausts the stack throws a `RangeError`.
    const tooHeavy = error instanceof OverLimitError || error instanceof RangeError || slowParagraph(raw) !== undefined
    return { id, unreadable: (error as Error).message, tooHeavy }
  }
  finally {
    // The server keeps the slides it draws: kept here too, they would fill the memory of the thread.
    forgetParsedSlides()
  }
}
