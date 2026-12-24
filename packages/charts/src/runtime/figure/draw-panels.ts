import type * as Plot from '@observablehq/plot'
import type { ChartData } from '../data.ts'
import type { PlannedPanel } from '../spec.ts'
import type { TextSize } from './names.ts'
import { chartNumbers, panelAxes } from './axes.ts'
import { numbersScale } from './names.ts'

/**
 * Draws the panels of a chart with Observable Plot, whose margins do not follow
 * the size of the texts (https://observablehq.com/plot/marks/axis): the panels
 * are drawn, their texts measured, and drawn again with the room these need.
 */

const SIDES = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'] as const
/** The margins of `Plot.plot`, in pixels. */
type Room = Record<typeof SIDES[number], number>
type Drawing = ReturnType<typeof Plot.plot>

// The texts have their room after two or three drawings; past this count, they keep the one they have.
const MAX_DRAWINGS = 6
// The texts of a chart whose names are crowded, over those of the slide: the size of its subtitle and of its legend.
const SMALL = 0.8

export interface ChartFrame {
  panels: PlannedPanel[]
  rows: ChartData['rows']
  /** The elements that hold the panels, laid out: the texts are measured there. */
  places: HTMLElement[]
  width: number
  /** The space between two panels. */
  gap: number
  /** The texts of the slide around the chart. */
  text: TextSize
  lang: string
}

/** The marks and the axes of a drawing: with a legend, Plot returns a figure that ends with them. */
function svgOf(drawing: Drawing): SVGSVGElement {
  return drawing.matches('svg') ? drawing as SVGSVGElement : drawing.querySelector<SVGSVGElement>(':scope > svg:last-of-type')!
}

const heightOf = (drawing: Drawing) => Number(svgOf(drawing).getAttribute('height'))

/** The sides of a text in the pixels of its drawing, whose slide may be scaled, or turned by a transition. */
function sidesOf(text: SVGTextElement) {
  const { x, y, width, height } = text.getBBox()
  const matrix = text.getCTM()!
  const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix))
  const across = corners.map(corner => corner.x)
  const down = corners.map(corner => corner.y)
  return { left: Math.min(...across), right: Math.max(...across), top: Math.min(...down), bottom: Math.max(...down) }
}

/**
 * The room the texts of a drawing need on each side of its marks, in whole pixels: the
 * text that goes the furthest, then the title of the axis, which Plot writes along the edge.
 */
function neededRoom(drawing: Drawing, room: Room, titleGap: number): Room {
  const svg = svgOf(drawing)
  const [width, height] = [Number(svg.getAttribute('width')), heightOf(drawing)]
  const texts: Room = { marginTop: 0, marginRight: 0, marginBottom: 0, marginLeft: 0 }
  const titles: Room = { ...texts }
  // The marks and the axes are groups; a text of the drawing itself is a warning of Plot, in its corner.
  for (const text of svg.querySelectorAll<SVGTextElement>('g text')) {
    const { left, right, top, bottom } = sidesOf(text)
    if (text.closest('[aria-label$="-axis label"]')) {
      const depth: Room = { marginTop: bottom, marginRight: width - left, marginBottom: height - top, marginLeft: right }
      const edge = SIDES.reduce((nearest, side) => depth[side] < depth[nearest] ? side : nearest)
      titles[edge] = Math.max(titles[edge], depth[edge] + titleGap)
      continue
    }
    const past: Room = { marginTop: -top, marginRight: right - width, marginBottom: bottom - height, marginLeft: -left }
    for (const side of SIDES)
      texts[side] = Math.max(texts[side], room[side] + past[side])
  }
  return Object.fromEntries(SIDES.map(side => [side, Math.ceil(texts[side] + titles[side])])) as Room
}

/** Draws each panel in its place, and returns their widths. */
export function drawPanels(plot: typeof Plot, { panels, rows, places, width, gap, text, lang }: ChartFrame): number[] {
  const numbers = chartNumbers(lang)
  const marks = panels.map(panel => panel.marks.map(({ mark, options, numericText }) => {
    const written = numericText && ((row: ChartData['rows'][number]) => {
      const cell = row[numericText.field]
      return typeof cell === 'number' ? numbers[numericText.names ? 'name' : 'value'](cell) : ''
    })
    const centered = (options.textAnchor ?? 'middle') === 'middle' && options.fontSize === undefined
    return { mark, options: { ...options, ...(written && { text: written }) }, centered: written && centered ? rows.map(written) : [] }
  }))
  // The numbers centered on the columns have one size in all the panels, which the widest of them gives.
  const widestNumber = Math.max(0, ...marks.flat().flatMap(({ centered }) => centered.map(text.widthOf)))

  // The first panel writes the names of the rows, which the panels share.
  const { y, marginLeft, marginRight } = panels[0]!.options as { y?: { axis?: string }, marginLeft?: number, marginRight?: number }
  const margin = (y?.axis === 'right' ? marginRight : marginLeft) ?? 0

  const roomsFor = (size: number) => panels.map(({ options }): Room => ({
    marginTop: Number(options.marginTop ?? size),
    marginRight: Number(options.marginRight ?? size),
    marginBottom: Number(options.marginBottom ?? size * 2),
    marginLeft: Number(options.marginLeft ?? size),
  }))
  /** The width of the marks, the same in each panel. Texts too long for the chart go past it, and leave the marks a sixteenth of it. */
  const marksWidth = (rooms: Room[]) => {
    const shared = width - gap * (panels.length - 1)
    const texts = rooms.reduce((sum, room) => sum + room.marginLeft + room.marginRight, 0)
    return Math.max(shared / 16, shared - texts) / panels.length
  }
  const panelWidths = (rooms: Room[]) => rooms.map(room => marksWidth(rooms) + room.marginLeft + room.marginRight)

  /** Draws a panel with texts at a scale of those of the slide, and columns `step` pixels apart when `x` holds categories. */
  function draw(index: number, options: Record<string, unknown>, rooms: Room[], scale: number, step?: number): Drawing {
    const fontSize = step && `${numbersScale(widestNumber * scale, step, text.size * scale)}em`
    const drawing = plot.plot({
      ...options,
      ...rooms[index],
      width: panelWidths(rooms)[index],
      marks: marks[index]!.map(({ mark, options, centered }) => (plot[mark] as (data: unknown, options: unknown) => Plot.Markish)(rows, { ...options, ...(centered.length && fontSize && { fontSize }) })),
      style: { background: 'transparent', color: 'currentColor', fontFamily: 'inherit', fontSize: `${scale}em`, overflow: 'visible' },
    } as Plot.PlotOptions)
    // A new style element has the browser compute the styles of the whole page again; ChartFigure.vue sizes the drawing.
    svgOf(drawing).querySelector(':scope > style')?.remove()
    return drawing
  }

  // The first drawing gives the scales, and the height of the panels: the one of the description, or the one Plot chooses.
  const firstRooms = roomsFor(text.size)
  const first = panels.map(({ options }, index) => draw(index, options, firstRooms, 1))
  const plotHeight = Math.max(...first.map(heightOf))
  /** The height of the marks, the same in each panel. Texts that take more than half of the chart make it higher, and the marks keep the other half. */
  const marksHeight = ([room]: Room[]) => Math.max(plotHeight / 2, plotHeight - room!.marginTop - room!.marginBottom)

  /** Draws the panels with the texts of the slide at this scale, until each has its room; undefined when their names are crowded and may be smaller. */
  function drawAt(scale: number): number[] | undefined {
    const size = text.size * scale
    const widthOf = (written: string) => text.widthOf(written) * scale
    let drawings = first
    let drawnRooms = firstRooms
    let rooms = roomsFor(size)
    for (let count = 1; ; count++) {
      const stretch = { across: marksWidth(rooms) / marksWidth(drawnRooms), down: marksHeight(rooms) / marksHeight(drawnRooms) }
      const axes = panels.map(({ options }, index) => panelAxes({
        scale: name => drawings[index]!.scale(name),
        title: name => svgOf(drawings[index]!).querySelector(`[aria-label="${name}-axis label"]`)?.textContent ?? '',
        shown: name => svgOf(drawings[index]!).querySelector(`[aria-label="${name}-axis tick label"]`) !== null,
      }, {
        stretch,
        width,
        panels: panels.length,
        margin,
        fixedHeight: options.height !== undefined,
        text: { size, widthOf },
        numbers,
      }))
      if (scale > SMALL && axes.some(({ crowded }) => crowded))
        return undefined

      // The marks of the panels line up: they share their height, and the room above and under them.
      const margins = rooms[0]!.marginTop + rooms[0]!.marginBottom
      const rowsHeight = Math.max(...axes.map(axis => axis.rowsHeight))
      const height = margins + (rowsHeight || marksHeight(rooms))
      drawings = panels.map(({ options }, index) => {
        const scales = Object.fromEntries(Object.entries(axes[index]!.options).map(([name, axis]) => [name, { ...options[name] as object, ...axis }]))
        const step = drawings[index]!.scale('x')?.step
        const drawing = draw(index, { ...options, ...scales, height }, rooms, scale, step && step * stretch.across)
        drawing.setAttribute('aria-hidden', 'true')
        places[index]?.replaceChildren(drawing)
        return drawing
      })
      drawnRooms = rooms

      const needed = drawings.map((drawing, index) => neededRoom(drawing, rooms[index]!, size / 4))
      const marginTop = Math.max(...needed.map(room => room.marginTop))
      const marginBottom = Math.max(...needed.map(room => room.marginBottom))
      const next = rooms.map((room, index): Room => ({
        marginTop: Math.max(room.marginTop, marginTop),
        marginRight: Math.max(room.marginRight, needed[index]!.marginRight),
        marginBottom: Math.max(room.marginBottom, marginBottom),
        marginLeft: Math.max(room.marginLeft, needed[index]!.marginLeft),
      }))
      if (count === MAX_DRAWINGS || next.every((room, index) => SIDES.every(side => room[side] === rooms[index]![side])))
        return panelWidths(rooms)
      rooms = next
    }
  }

  return drawAt(1) ?? drawAt(SMALL)!
}
