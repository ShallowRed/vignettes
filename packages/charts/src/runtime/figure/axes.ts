import type { Scale } from '@observablehq/plot'
import type { AxisNames, TextSize } from './names.ts'
import { columnNames, rowNames } from './names.ts'

/** The texts of the axes of a panel, written so that they do not cover one another. */

const SCALES = ['x', 'y', 'fx', 'fy'] as const
export type ScaleName = typeof SCALES[number]

/** The numbers of a chart in the language of its deck: a value, or a name, such as a year, whose digits stay together. */
export interface ChartNumbers {
  value: (value: number) => string
  name: (value: number) => string
}

/** What a drawing says of its axes. */
export interface DrawnAxes {
  scale: (name: ScaleName) => Scale | undefined
  title: (name: ScaleName) => string
  /** Whether the axis is drawn: the description may hide it. */
  shown: (name: ScaleName) => boolean
}

export interface PanelFrame {
  /** The width and the height of the marks over those they have in the drawing that gives the scales. */
  stretch: { across: number, down: number }
  /** The width of the chart, all its panels included. */
  width: number
  panels: number
  /** The margin the description gives to the names of the rows, 0 without one. */
  margin: number
  /** Whether the description gives the height of the panel. */
  fixedHeight: boolean
  text: TextSize
  numbers: ChartNumbers
}

/** The options of `Plot.plot` for the axis of a scale. */
interface AxisOptions {
  tickFormat: (value: never) => string
  tickPadding: number
  tickSpacing?: number
  tickRotate?: number
  labelAnchor?: 'top'
}

export interface PanelAxes {
  options: Partial<Record<ScaleName, AxisOptions>>
  /** The names lack room: those of columns are turned, skipped or on more than two lines, those of rows are higher than their rows. */
  crowded: boolean
  /** The height of the rows, which their names set, 0 without rows or when the description gives the height. */
  rowsHeight: number
}

export function chartNumbers(lang: string): ChartNumbers {
  return { value: new Intl.NumberFormat(lang).format, name: new Intl.NumberFormat(lang, { useGrouping: false }).format }
}

// Plot writes whole numbers between these bounds as years (https://observablehq.com/plot/features/scales).
const isYear = (value: number) => Number.isInteger(value) && value >= 1500 && value <= 2500

/** The numbers of an axis: their form, and the space between two ticks. */
function numberAxis({ type, ...scale }: Scale, across: boolean, { stretch, text: { size, widthOf }, numbers }: PanelFrame) {
  const [domain, range] = [scale.domain, scale.range].map(values => [...values as Iterable<number>])
  const ends = [domain![0]!, domain!.at(-1)!]
  const years = across && ends.every(isYear)
  const tickFormat = years ? numbers.name : numbers.value
  const room = across ? Math.max(2.5 * size, ...ends.map(value => widthOf(tickFormat(value)) + 0.75 * size)) : 2 * size
  if (type !== 'linear')
    return { tickFormat, tickSpacing: room }
  // Plot writes the ticks 1, 2 or 5 times a power of ten apart: the first of these steps that leaves the numbers their room, and no part of a year.
  const unit = Math.abs((range!.at(-1)! - range![0]!) / (ends[1]! - ends[0]! || 1)) * (across ? stretch.across : stretch.down)
  const least = Math.max(room / unit, years ? 1 : 0)
  const power = 10 ** Math.floor(Math.log10(least))
  const step = power * [1, 2, 5, 10].find(factor => factor * power >= least)!
  return { tickFormat, tickSpacing: step * unit }
}

/** The axes of a panel, from those of a drawing. */
export function panelAxes(drawn: DrawnAxes, frame: PanelFrame): PanelAxes {
  const { stretch, width, panels, margin, fixedHeight, text, numbers } = frame
  const axes: PanelAxes = { options: {}, crowded: false, rowsHeight: 0 }
  for (const key of SCALES) {
    const scale = drawn.scale(key)
    if (!scale)
      continue
    const across = key === 'x' || key === 'fx'
    const tickPadding = text.size / 3
    if (scale.step === undefined) {
      axes.options[key] = { ...numberAxis(scale, across, frame), tickPadding }
      continue
    }
    const domain = [...scale.domain as Iterable<string | number | null>]
    const automatic = key === 'y' && !fixedHeight
    const step = automatic ? 1.8 * text.size : scale.step * (across ? stretch.across : stretch.down)
    const rowsCount = domain.length * [...drawn.scale('fy')?.domain ?? ['']].length
    if (automatic)
      axes.rowsHeight = step * rowsCount
    // A hidden axis writes no name.
    if (!drawn.shown(key))
      continue

    const names = domain.map(value => typeof value === 'number' ? numbers.name(value) : value ?? '')
    let written: AxisNames
    let labelAnchor: 'top' | undefined
    if (across) {
      written = columnNames(names, step, width / 4, text)
      axes.crowded ||= written.angle !== undefined || written.lines.some(({ length }) => length !== 1 && length !== 2)
    }
    else {
      // The names take 1.5 times the width of the marks of a panel at most, unless the description gives them more.
      const rows = rowNames(names, Math.max(margin, 1.5 * width / (panels + 1.5)), text)
      const needed = rows.step + text.size / 4
      written = rows
      axes.crowded ||= needed > step
      if (automatic)
        axes.rowsHeight = Math.max(step, needed) * rowsCount
      // Plot writes the title along the rows; one that goes past the margins goes above them.
      if (text.widthOf(drawn.title(key)) > (axes.rowsHeight || step * names.length) + 2 * text.size)
        labelAnchor = 'top'
    }
    const lines = new Map(domain.map((value, index) => [value, written.lines[index]!.join('\n')]))
    axes.options[key] = { tickFormat: (value: string | number | null) => lines.get(value) ?? '', tickPadding, tickRotate: written.angle, labelAnchor }
  }
  return axes
}
