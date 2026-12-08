import type { MDCParserResult } from '@nuxtjs/mdc'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { PARAGRAPH_BRACKET_LIMIT, slowParagraph } from '@vignettes/core/deck'

type ParseOptions = Omit<NonNullable<Parameters<typeof parseMarkdown>[1]>, 'configs'>

/** A compiled deck text, with the error that its compilation threw. */
interface Compiled {
  body: MDCParserResult['body'] & { failure?: unknown }
}

/**
 * Keeps the error of the compiler of MDC in its result. After an asynchronous
 * plugin, unified calls the compiler outside the promise of the parse: an error
 * it throws there, such as the stack overflow of a text nested too deep, leaves
 * that promise without an end.
 */
function keepCompilerError(this: any) {
  const compile = this.Compiler
  this.Compiler = (...args: unknown[]): Compiled => {
    try {
      return compile(...args)
    }
    catch (failure) {
      return { body: { type: 'root', children: [], failure } }
    }
  }
}

/**
 * `parseMarkdown` of MDC, whose promise always ends: an error of the compiler
 * rejects it. So does a text that holds, between two empty lines, more closing
 * brackets than `PARAGRAPH_BRACKET_LIMIT`: the parser would read it for
 * seconds or minutes, and the text is refused before the parse.
 */
export async function parseSettled(markdown: string, options: ParseOptions = {}): Promise<MDCParserResult> {
  const slow = slowParagraph(markdown)
  if (slow)
    throw new Error(`The lines from line ${slow.line} to the next empty line hold more than ${PARAGRAPH_BRACKET_LIMIT} closing brackets: they cannot be read.`)
  const parsed = await parseMarkdown(markdown, { ...options, configs: [{ unified: { post: processor => processor.use(keepCompilerError) } }] })
  const { failure } = parsed.body as Compiled['body']
  if (failure)
    throw failure
  return parsed
}
