import { containerPrefix, isTableDelimiter } from './text-edits.ts'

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

/**
 * The cells the tables of a deck may hold together, header cells included.
 * The server draws every slide of a deck at each visit of a page, in a time
 * that grows with the number of cells: on 0.5 CPU and 512 MB, the first visit
 * of a deck with a table of 3 columns takes about 0.5 s at this limit and 1 s
 * at 1 500 cells, and a table of 30 000 cells exhausts the memory of the
 * process.
 */
export const TABLE_CELL_LIMIT = 1000

/**
 * The first table of `text` at which its tables hold together more cells than
 * the limit, with the line of its header (1-based). A table starts at a line
 * followed by a delimiter row, its rows run to the next empty line, and each
 * row has as many cells as the delimiter row. A table in a quote or in a list
 * item counts once its quote marks and its indentation are set aside. The
 * lines of code, fenced or indented, count with the others.
 */
export function longTable(text: string): { line: number } | undefined {
  const lines = text.split('\n').map(written => written.replace(/\r$/, '')).map(line => line.slice(containerPrefix(line).length))
  let cells = 0
  for (let index = 1; index < lines.length; index++) {
    const delimiter = lines[index]!
    if (EMPTY_LINE.test(lines[index - 1]!) || !isTableDelimiter(delimiter))
      continue
    const columns = delimiter.trim().replace(/^\||\|$/g, '').split('|').length
    let end = index + 1
    while (end < lines.length && !EMPTY_LINE.test(lines[end]!))
      end++
    cells += (end - index) * columns
    if (cells > TABLE_CELL_LIMIT)
      return { line: index }
    index = end
  }
  return undefined
}
