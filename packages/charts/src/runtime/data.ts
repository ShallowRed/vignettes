import { csvParseRows } from 'd3-dsv'

/**
 * The data of a chart, read from the CSV block of `::Chart`: RFC 4180
 * (https://www.rfc-editor.org/rfc/rfc4180) by d3-dsv, the first row naming the
 * fields. A column whose cells are all numbers, or empty, is numeric.
 */

export type ChartCell = string | number | null

export interface ChartData {
  fields: string[]
  /** One record per row, a numeric cell as a number, an empty cell as `null`. */
  rows: Record<string, ChartCell>[]
  /** The cells as written, spaces included, for the data table. */
  written: string[][]
  numeric: ReadonlySet<string>
}

/** What keeps the data from being read; `line` counts from 1 in the block, the header included. */
export type ChartDataError
  = | { code: 'no-data' }
    | { code: 'empty-field', line: 1 }
    | { code: 'duplicate-field', line: 1, field: string }
    | { code: 'row-length', line: number, expected: number, found: number }
    | { code: 'mixed-decimals', field: string }

// A sign, digits grouped by three with a space or not grouped, a decimal part
// after `.` or `,`. The comma is always decimal: `1,234` is 1.234.
const NUMBER_RE = /^-?(?:\d{1,3}(?:[ \xA0\u202F]\d{3})+|\d+)(?:([.,])\d+)?$/

/** The number a cell writes, with its decimal mark; undefined for a text. */
function readNumber(cell: string): { value: number, mark?: string } | undefined {
  const match = NUMBER_RE.exec(cell)
  if (!match)
    return undefined
  return { value: Number(cell.replace(/[ \xA0\u202F]/g, '').replace(',', '.')), mark: match[1] }
}

export function readChartData(text: string): { data: ChartData } | { error: ChartDataError } {
  // A row ends at a line break; spaces at the end of the last row belong to its last cell.
  let end = text.length
  while (text[end - 1] === '\n' || text[end - 1] === '\r')
    end--
  const parsed = csvParseRows(text.slice(0, end))
  const [header, ...body] = parsed
  if (!header || !body.length)
    return { error: { code: 'no-data' } }
  // The line of the block where each row starts: a quoted cell may hold line breaks.
  const lines: number[] = []
  let line = 1
  for (const row of parsed) {
    lines.push(line)
    line += 1 + row.reduce((breaks, cell) => breaks + (cell.match(/\n/g)?.length ?? 0), 0)
  }
  const fields = header.map(field => field.trim())
  if (fields.some(field => !field))
    return { error: { code: 'empty-field', line: 1 } }
  const named = new Set<string>()
  const duplicate = fields.find(field => named.size === named.add(field).size)
  if (duplicate)
    return { error: { code: 'duplicate-field', line: 1, field: duplicate } }
  const written = body
  const cells = body.map(row => row.map(cell => cell.trim()))
  const short = cells.findIndex(row => row.length !== fields.length)
  if (short !== -1)
    return { error: { code: 'row-length', line: lines[short + 1]!, expected: fields.length, found: cells[short]!.length } }

  const numeric = new Set<string>()
  for (const [column, field] of fields.entries()) {
    const filled = cells.map(row => row[column]!).filter(Boolean)
    const numbers = filled.map(readNumber)
    if (!filled.length || numbers.some(number => !number))
      continue
    if (new Set(numbers.map(number => number!.mark).filter(Boolean)).size > 1)
      return { error: { code: 'mixed-decimals', field } }
    numeric.add(field)
  }
  // A value reads its cell without the spaces around it; the table shows the cell as written.
  const rows = cells.map(row => Object.fromEntries(fields.map((field, column) => {
    const cell = row[column]!
    return [field, !cell ? null : numeric.has(field) ? readNumber(cell)!.value : cell]
  })))
  return { data: { fields, rows, written, numeric } }
}
