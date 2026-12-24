/** The names of the categories along an axis, cut into lines, turned or skipped to fit the room of the chart, and the numbers of its columns. */

/** The size of the texts, in pixels, and the width of each at this size. */
export interface TextSize {
  size: number
  widthOf: (text: string) => number
}

/** The lines of each name, none for a name that is skipped. */
export interface AxisNames {
  lines: string[][]
  /** The rotation of the names, in degrees. */
  angle?: number
}

/** Cuts a name at its spaces and after its hyphens, into the fewest lines no wider than `width`, as even as they can be; a longer word stays whole. */
export function nameLines(name: string, width: number, widthOf: TextSize['widthOf']): string[] {
  const parts = name.match(/[^ -]*[ -]|[^ -]+/g) ?? []
  const cut = (most: number) => {
    const lines = ['']
    for (const part of parts) {
      const line = lines.at(-1)!
      if (line && widthOf((line + part).trimEnd()) > most)
        lines.push(part)
      else
        lines[lines.length - 1] = line + part
    }
    return lines.map(line => line.trimEnd())
  }
  const widest = (lines: string[]) => Math.max(...lines.map(widthOf))
  let lines = cut(width)
  for (;;) {
    const narrower = cut(widest(lines) - 1)
    if (narrower.length > lines.length || widest(narrower) >= widest(lines))
      return lines
    lines = narrower
  }
}

/** The names of columns `step` pixels apart, which lean when a word is wider than its column, up to a name `longestLeaning` pixels long. */
export function columnNames(names: string[], step: number, longestLeaning: number, { size, widthOf }: TextSize): AxisNames {
  const inColumn = names.map(name => nameLines(name, step - size / 2, widthOf))
  if (inColumn.flat().every(line => widthOf(line) <= step - size / 2))
    return { lines: inColumn }

  const longest = Math.max(...names.map(widthOf))
  if (longest <= longestLeaning && step * Math.SQRT1_2 > size)
    return { lines: names.map(name => [name]), angle: -45 }

  // Columns narrower than a line of text, such as the days of a year: one name in several.
  if (step < size) {
    const every = Math.ceil((longest + size / 2) / step)
    return { lines: names.map((name, index) => index % every ? [] : [name]) }
  }

  // Upright names take the lines their columns hold.
  const count = Math.max(1, Math.floor(step / size - 0.2))
  let width = Math.max(longest / count, ...names.flatMap(name => nameLines(name, 0, widthOf)).map(widthOf))
  while (names.some(name => nameLines(name, width, widthOf).length > count))
    width += size
  return { lines: names.map(name => nameLines(name, width, widthOf)), angle: -90 }
}

/** The names of rows, on lines no wider than `width`, and the least distance between two rows whose names do not touch. */
export function rowNames(names: string[], width: number, { size, widthOf }: TextSize): AxisNames & { step: number } {
  const lines = names.map(name => nameLines(name, width, widthOf))
  const [first = 1, second = 1] = lines.map(({ length }) => length).sort((a, b) => b - a)
  return { lines, step: (first + second) / 2 * size }
}

/** The scale of the numbers centered on columns `step` pixels apart, the widest `width` pixels wide: smaller when they would touch, down to half their size. */
export function numbersScale(width: number, step: number, size: number): number {
  return Math.min(1, Math.max(0.5, (step - size / 4) / width))
}
