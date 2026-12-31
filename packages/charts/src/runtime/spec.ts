import type { ChartData } from './data.ts'
import { z } from 'zod'

/**
 * The description of a chart, as the YAML head of `::Chart` writes it: the
 * options of `Plot.plot` (https://observablehq.com/plot/features/plots) and of
 * its marks, in a closed list, and the keys of Vignettes (`alt`, `title`,
 * `subtitle`, `caption`, `panels`). No option takes a function and none writes
 * a link: the description is data, and `chartPlan` turns it into the options of
 * each panel, as data too.
 */

const MARK_NAMES = ['barX', 'barY', 'dot', 'line', 'lineX', 'lineY', 'areaY', 'text', 'ruleX', 'ruleY', 'tickX', 'tickY', 'cell'] as const
export type MarkName = typeof MARK_NAMES[number]

/** The value of a channel standing for the field of the current panel. */
const PANEL_FIELD = '$panel'

const CHANNELS = ['x', 'y', 'x1', 'x2', 'y1', 'y2', 'fx', 'fy', 'fill', 'stroke', 'r', 'text', 'z'] as const
const COLOR_CHANNELS = new Set<string>(['fill', 'stroke'])

// The CSS named colors (https://www.w3.org/TR/css-color-4/#named-colors).
const NAMED_COLORS = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen currentcolor none').split(' '))

/** A color the description may write: hexadecimal, a CSS named color, or a custom property of the theme. `url(…)` is refused. */
function isChartColor(value: string): boolean {
  const color = value.trim().toLowerCase()
  return /^#[0-9a-f]{3,8}$/.test(color) || /^var\(--[\w-]+\)$/.test(color) || NAMED_COLORS.has(color)
}

// YAML reads `title: 2024` as a number.
const text = z.union([z.string(), z.number().transform(String)])
const channel = z.union([z.string().min(1), z.number()])
const SORT_REDUCERS = ['first', 'last', 'count', 'distinct', 'sum', 'min', 'max', 'mean', 'median', 'mode'] as const
const sortValue = z.union([
  // The order of the rows.
  z.null(),
  z.string().regex(/^-?(?:[xyr]|width|height|fill|stroke|data)$/),
  z.strictObject({ value: z.string().regex(/^-?(?:[xyr]|width|height|fill|stroke|data)$/), reduce: z.enum(SORT_REDUCERS).optional(), reverse: z.boolean().optional(), limit: z.number().int().optional() }),
])

const markSchema = z.strictObject({
  mark: z.enum(MARK_NAMES),
  ...Object.fromEntries(CHANNELS.map(name => [name, channel.optional()])) as Record<typeof CHANNELS[number], z.ZodOptional<typeof channel>>,
  sort: z.union([z.null(), z.partialRecord(z.enum(['x', 'y', 'fx', 'fy', 'color']), sortValue)]).optional(),
  dx: z.number().optional(),
  dy: z.number().optional(),
  textAnchor: z.enum(['start', 'middle', 'end']).optional(),
  lineAnchor: z.enum(['top', 'middle', 'bottom']).optional(),
  fontSize: z.number().optional(),
  fontWeight: z.union([z.number(), z.enum(['normal', 'bold'])]).optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
  strokeOpacity: z.number().min(0).max(1).optional(),
  strokeWidth: z.number().min(0).optional(),
  inset: z.number().optional(),
  insetTop: z.number().optional(),
  insetRight: z.number().optional(),
  insetBottom: z.number().optional(),
  insetLeft: z.number().optional(),
  curve: z.enum(['linear', 'step', 'step-after', 'step-before', 'monotone-x', 'monotone-y', 'natural', 'basis', 'cardinal', 'catmull-rom']).optional(),
})

const positionScale = z.strictObject({
  label: text.nullable().optional(),
  domain: z.array(z.union([z.string(), z.number()])).optional(),
  grid: z.boolean().optional(),
  axis: z.union([z.null(), z.enum(['top', 'bottom', 'left', 'right'])]).optional(),
  reverse: z.boolean().optional(),
  nice: z.boolean().optional(),
  zero: z.boolean().optional(),
  type: z.enum(['linear', 'log', 'sqrt', 'band', 'point']).optional(),
})

const colorScale = z.strictObject({
  label: text.nullable().optional(),
  reverse: z.boolean().optional(),
  domain: z.array(z.union([z.string(), z.number()])).optional(),
  range: z.array(z.string().refine(isChartColor)).optional(),
  scheme: z.enum(['observable10', 'tableau10', 'category10', 'blues', 'greens', 'oranges', 'purples', 'reds', 'greys', 'viridis', 'rdbu', 'rdylbu']).optional(),
  legend: z.boolean().optional(),
  type: z.enum(['categorical', 'ordinal', 'linear', 'sqrt', 'log']).optional(),
})

export const chartSpecSchema = z.strictObject({
  alt: text.pipe(z.string().trim().min(1)),
  title: text.optional(),
  subtitle: text.optional(),
  caption: text.optional(),
  marks: z.array(markSchema).min(1),
  panels: z.array(z.strictObject({ field: text.pipe(z.string().min(1)), title: text.optional(), subtitle: text.optional() })).min(1).optional(),
  x: positionScale.optional(),
  y: positionScale.optional(),
  fx: positionScale.optional(),
  fy: positionScale.optional(),
  color: colorScale.optional(),
  height: z.number().positive().optional(),
  marginLeft: z.number().min(0).optional(),
  marginRight: z.number().min(0).optional(),
  marginTop: z.number().min(0).optional(),
  marginBottom: z.number().min(0).optional(),
  inset: z.number().optional(),
})

export type ChartSpec = z.infer<typeof chartSpecSchema>
export type ChartMark = z.infer<typeof markSchema>
export type ChartPanel = NonNullable<ChartSpec['panels']>[number]

/** What keeps a description from being drawn. */
export type ChartSpecError
  = | { code: 'missing', path: string }
    | { code: 'unknown-key', path: string, key: string }
    | { code: 'invalid', path: string }
    | { code: 'unknown-field', field: string }
    | { code: 'panel-without-panels' }
    | { code: 'panel-sort' }

/** A mark as `Plot[mark](rows, options)` draws it. */
export interface PlannedMark {
  mark: MarkName
  options: Record<string, unknown>
  /** The field of `text` when it holds numbers, which the component formats: values, or the names of categories. */
  numericText?: { field: string, names: boolean }
}

/** A panel: its texts and the options of `Plot.plot`, without `marks`, which come apart. */
export interface PlannedPanel {
  title?: string
  subtitle?: string
  options: Record<string, unknown>
  marks: PlannedMark[]
}

/** The tints of the theme kit, in their order, for a categorical color scale. */
export const CATEGORY_COLORS = ['blue', 'green', 'yellow', 'orange', 'brown', 'pink', 'purple', 'grey'].map(name => `var(--palette-${name}-text)`)

const FILLED = new Set<MarkName>(['barX', 'barY', 'areaY', 'cell', 'dot'])
const STROKED = new Set<MarkName>(['line', 'lineX', 'lineY', 'ruleX', 'ruleY', 'tickX', 'tickY'])
// A row or a column of bars takes two thirds of its step, and the blank before the next one the last third.
const BAND_PADDING = { paddingInner: 1 / 3, paddingOuter: 0 }
const SCALE_CHANNELS = { x: ['x', 'x1', 'x2'], y: ['y', 'y1', 'y2'] } as const
// The channels a mark reads as categories, even when their field holds numbers, such as years.
const CATEGORY_CHANNELS: Partial<Record<MarkName, readonly ('x' | 'y')[]>> = { barX: ['y'], barY: ['x'], cell: ['x', 'y'], tickX: ['y'], tickY: ['x'] }

/** The field an option of a planned mark names: a text, or the `value` of `{ value }`; with `fields`, only one of them. */
function fieldOf(option: unknown, fields?: ReadonlySet<string>): string | undefined {
  const field = typeof option === 'string' ? option : (option as { value?: unknown } | undefined)?.value
  return typeof field === 'string' && (!fields || fields.has(field)) ? field : undefined
}

/** Reads the props of `::Chart` as a description, or says what is wrong with them. */
export function readChartSpec(props: Record<string, unknown>): { spec: ChartSpec } | { error: ChartSpecError } {
  const defined = Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined))
  const parsed = chartSpecSchema.safeParse(defined)
  if (parsed.success)
    return { spec: parsed.data }
  const issue = parsed.error.issues[0]!
  const path = issue.path.join('.')
  if (issue.code === 'unrecognized_keys')
    return { error: { code: 'unknown-key', path, key: issue.keys[0]! } }
  const written = issue.path.reduce<unknown>((value, key) => (value as Record<PropertyKey, unknown> | undefined)?.[key], defined)
  return { error: { code: written === undefined ? 'missing' : 'invalid', path } }
}

/**
 * The panels of a chart: one, or one per entry of `panels`, each drawing the
 * marks with `$panel` replaced by its field, on its own scales. Every panel
 * after the first hides the axis of the categories, which the first one shows,
 * so that the rows line up.
 */
export function chartPlan(spec: ChartSpec, data: ChartData): { panels: PlannedPanel[] } | { error: ChartSpecError } {
  const usesPanel = spec.marks.some(mark => CHANNELS.some(name => mark[name] === PANEL_FIELD))
  if (usesPanel && !spec.panels)
    return { error: { code: 'panel-without-panels' } }
  // Each panel would sort its categories by its own field, and their rows would not line up.
  if ((spec.panels?.length ?? 0) > 1 && spec.marks.some(mark => Object.values(mark.sort ?? {}).some(order => order !== null)))
    return { error: { code: 'panel-sort' } }
  const fields = new Set(data.fields)
  const panels = spec.panels ?? [{ field: undefined, title: undefined, subtitle: undefined }]
  const categories = new Set(spec.marks.flatMap(mark => (CATEGORY_CHANNELS[mark.mark] ?? []).map(name => mark[name])))
  const planned: PlannedPanel[] = []
  for (const [index, panel] of panels.entries()) {
    const marks: PlannedMark[] = []
    for (const mark of spec.marks) {
      const options: Record<string, unknown> = {}
      for (const [name, written] of Object.entries(mark)) {
        if (name === 'mark' || written === undefined)
          continue
        if (!(CHANNELS as readonly string[]).includes(name)) {
          options[name] = written
          continue
        }
        // A channel holds a field, `$panel` or a number (`markSchema`).
        const value = written === PANEL_FIELD ? panel.field! : written as string | number
        // Plot reads a text naming a color as a constant: a field named `red` takes
        // the form `{ value }`, which its marks read as a field (plot.js 4487).
        if (typeof value === 'number')
          options[name] = value
        else if (fields.has(value))
          options[name] = COLOR_CHANNELS.has(name) && isChartColor(value) ? { value } : value
        else if (COLOR_CHANNELS.has(name) && isChartColor(value))
          options[name] = value
        else
          return { error: { code: 'unknown-field', field: value } }
      }
      if (FILLED.has(mark.mark) && options.fill === undefined)
        options.fill = 'var(--accent)'
      if (STROKED.has(mark.mark)) {
        // A rule at a given value is the base line or a limit, which the text names; the others draw data.
        const reference = typeof (mark.mark === 'ruleX' ? options.x : mark.mark === 'ruleY' ? options.y : undefined) === 'number'
        options.stroke ??= reference ? 'currentColor' : 'var(--accent)'
        if (!reference)
          options.strokeWidth ??= 3
      }
      const text = fieldOf(options.text)
      marks.push({ mark: mark.mark, options, ...(text && data.numeric.has(text) && { numericText: { field: text, names: categories.has(text) } }) })
    }

    // Bars stand on a line at zero; a description that draws its own rule there keeps it alone.
    for (const [bar, rule, scale] of [['barX', 'ruleX', 'x'], ['barY', 'ruleY', 'y']] as const) {
      if (spec[scale]?.type !== 'log' && marks.some(({ mark, options }) => mark === bar && options[scale] !== undefined) && !marks.some(({ mark, options }) => mark === rule && options[scale] === 0))
        marks.push({ mark: rule, options: { [scale]: 0, stroke: 'currentColor' } })
    }

    const numericScales = (['x', 'y'] as const).filter(scale => marks.some(mark => SCALE_CHANNELS[scale].some((name) => {
      const field = fieldOf(mark.options[name])
      return field !== undefined && data.numeric.has(field) && !categories.has(field)
    })))
    const categoryScale = (['y', 'x'] as const).find(scale => !numericScales.includes(scale) && marks.some(mark => SCALE_CHANNELS[scale].some(name => mark.options[name] !== undefined)))
    // A color channel on a text field draws categories; on a numeric one, Plot interpolates and takes its own scheme.
    const coloredByField = marks.some(mark => [...COLOR_CHANNELS].some((name) => {
      const field = fieldOf(mark.options[name], fields)
      return field !== undefined && !data.numeric.has(field)
    }))

    const options: Record<string, unknown> = {}
    for (const key of ['height', 'marginLeft', 'marginRight', 'marginTop', 'marginBottom', 'inset'] as const) {
      if (spec[key] !== undefined)
        options[key] = spec[key]
    }
    for (const scale of ['x', 'y', 'fx', 'fy'] as const) {
      if (spec[scale])
        options[scale] = { ...spec[scale] }
    }
    // The names of the categories speak for themselves: their axis has a title when the description gives one.
    if (categoryScale)
      options[categoryScale] = { label: null, ...options[categoryScale] as object }
    // The bars of a group touch, and a blank stands between two groups.
    const bars = marks.some(({ mark }) => mark === 'barX' || mark === 'barY') && !marks.some(({ mark }) => mark === 'cell')
    if (bars && categoryScale) {
      const group = `f${categoryScale}` as const
      const grouped = marks.some(mark => mark.options[group] !== undefined)
      options[categoryScale] = { ...(grouped ? { padding: 0 } : BAND_PADDING), ...options[categoryScale] as object }
      if (grouped)
        options[group] = { ...BAND_PADDING, label: null, ...options[group] as object }
    }
    if (index > 0 && categoryScale) {
      options[categoryScale] = { ...options[categoryScale] as object, axis: null }
      if (categoryScale === 'y')
        options.marginLeft = 0
    }
    if (spec.color || coloredByField)
      options.color = { ...(coloredByField && !spec.color?.range && !spec.color?.scheme && { range: CATEGORY_COLORS }), ...spec.color }
    planned.push({ ...(panel.title && { title: panel.title }), ...(panel.subtitle && { subtitle: panel.subtitle }), options, marks })
  }
  return { panels: planned }
}
