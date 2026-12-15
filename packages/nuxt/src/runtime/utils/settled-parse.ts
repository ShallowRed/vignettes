import type { Highlighter, MDCParserResult } from '@nuxtjs/mdc'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { PARAGRAPH_BRACKET_LIMIT, slowParagraph } from '@vignettes/core/deck'
import { DECK_CODE_THEME } from '@vignettes/core/render'

type ParseOptions = Omit<NonNullable<Parameters<typeof parseMarkdown>[1]>, 'configs' | 'highlight'>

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
 * Colors a code block in the process that reads the deck: the server for a
 * page, the browser for the preview of the editor. A block that the highlighter
 * cannot color keeps its text. MDC looks a language up, in lower case, among
 * the keys of a plain object: a name that every object inherits, such as
 * `constructor`, breaks its highlighter for the blocks that follow, so it reads
 * as plain text.
 */
const highlighter: Highlighter = async (code, lang, theme, options) => {
  try {
    const { default: highlight } = await import('#mdc-highlighter')
    return await highlight(code, String(lang).toLowerCase() in {} ? 'text' : lang, theme, options)
  }
  catch {
    return { tree: [{ type: 'text', value: code }], className: '', style: '', inlineStyle: '' }
  }
}

/**
 * `parseMarkdown` of MDC, whose promise always ends: an error of the compiler
 * rejects it. So does a text that holds, between two empty lines, more closing
 * brackets than `PARAGRAPH_BRACKET_LIMIT`: the parser would read it for
 * seconds or minutes, and the text is refused before the parse.
 *
 * MDC merges `DECK_CODE_THEME` over the `mdc.highlight.theme` of the host: its
 * keys replace those of the host, and the other keys of the host stay. The
 * highlighter loads its themes with `DECK_HIGHLIGHT` (`build/highlight.ts`).
 * The text of a component keeps its paragraph, which the components and the
 * themes draw: Docus sets `autoUnwrap` for its pages, which MDC would read here.
 */
export async function parseSettled(markdown: string, options: ParseOptions = {}): Promise<MDCParserResult> {
  const slow = slowParagraph(markdown)
  if (slow)
    throw new Error(`The lines from line ${slow.line} to the next empty line hold more than ${PARAGRAPH_BRACKET_LIMIT} closing brackets: they cannot be read.`)
  const plugins = options.remark?.plugins
  const remark = { ...options.remark, plugins: { ...plugins, 'remark-mdc': { ...plugins?.['remark-mdc'], options: { autoUnwrap: false } } } }
  const parsed = await parseMarkdown(markdown, { ...options, remark, highlight: { theme: DECK_CODE_THEME, highlighter }, configs: [{ unified: { post: processor => processor.use(keepCompilerError) } }] })
  const { failure } = parsed.body as Compiled['body']
  if (failure)
    throw failure
  return parsed
}
