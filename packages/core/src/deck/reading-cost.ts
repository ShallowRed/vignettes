/**
 * The closing brackets the lines between two empty lines may hold. The parser
 * of the slides (micromark) reads a paragraph in a time that grows as the
 * square of their number: about 10 ms at this limit, and more than a minute
 * at 128 000.
 */
export const PARAGRAPH_BRACKET_LIMIT = 2000

// An empty line, as the parser reads one: spaces and tabs alone. A line of other blank characters continues its paragraph.
const EMPTY_LINE = /^[ \t]*$/

/**
 * The first run of lines of `text` that holds more closing brackets than the
 * limit, with the line it starts on (1-based). A run goes from an empty line
 * to the next: the parser reads a paragraph inside such a run. The lines of
 * fenced code count with the others: `walk` of `scan.ts` and the parser
 * disagree on where some fences end.
 */
export function slowParagraph(text: string): { line: number } | undefined {
  let line: number | undefined
  let brackets = 0
  for (const [index, written] of text.split('\n').entries()) {
    if (EMPTY_LINE.test(written.replace(/\r$/, ''))) {
      line = undefined
      brackets = 0
      continue
    }
    line ??= index + 1
    for (let at = written.indexOf(']'); at !== -1; at = written.indexOf(']', at + 1))
      brackets++
    if (brackets > PARAGRAPH_BRACKET_LIMIT)
      return { line }
  }
  return undefined
}
