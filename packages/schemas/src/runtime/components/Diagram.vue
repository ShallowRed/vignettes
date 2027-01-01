<script setup lang="ts">
import type { Point } from '../diagram-route.ts'
import type { DiagramAreaRegistration, DiagramEdgeRegistration, DiagramNodeRegistration, DiagramSide } from '../injection-keys.ts'
import { REVEAL_SYNC } from '@vignettes/nuxt/injection-keys'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, useId } from 'vue'
import { labelLines, rankedLayout } from '../diagram-layout.ts'
import { roundedPath } from '../diagram-route.ts'
import { DIAGRAM } from '../injection-keys.ts'

// Pictogram cards (`::Node`) linked by drawn arrows (`::Edge`). `layout="grid"`
// places the cards where their `at` says; `layout="auto"` lets dagre place
// them by rank. Nodes and edges are Reveal fragments in writing order unless
// they carry a `step`.
interface Props {
  /**
   * `grid` places each node at its `at` cell; `auto` ranks the nodes with dagre and ignores `at`.
   * @fr `grid` place chaque nœud dans la case de son `at` ; `auto` range les nœuds avec dagre et ignore `at`.
   */
  layout?: 'grid' | 'auto'
  /**
   * Number of grid columns.
   * @fr Nombre de colonnes de la grille.
   */
  cols?: string | number
  /**
   * Column tracks as a CSS `grid-template-columns` value; overrides `cols`.
   * @fr Colonnes de la grille, en valeur CSS de `grid-template-columns` ; remplace `cols`.
   */
  columns?: string
  /**
   * Number of grid rows; the grid takes as many as its nodes need when absent.
   * @fr Nombre de rangées de la grille ; sans lui, la grille prend autant de rangées que ses nœuds en demandent.
   */
  rows?: string | number
  /**
   * Rank direction for the automatic layout: left to right or top to bottom.
   * @fr Sens de la disposition automatique : de gauche à droite ou de haut en bas.
   */
  direction?: 'LR' | 'TB'
  /**
   * Scale of the cards; `xs` leaves room for the arrows and their labels in a stack of cards.
   * @fr Taille des cartes ; `xs` laisse la place aux flèches et à leurs libellés dans une pile de cartes.
   */
  size?: 'xs' | 'sm' | 'md' | 'lg'
  /**
   * Shows the nodes and the edges one at a time, in writing order; each edge appears with the later of its nodes.
   * @fr Montre les nœuds et les liens un à un, dans l'ordre d'écriture ; un lien apparaît avec le dernier de ses deux nœuds.
   */
  fragments?: boolean
  /**
   * Dims the nodes already shown once a later one is current.
   * @fr Atténue les nœuds déjà montrés quand un nœud suivant apparaît.
   */
  dim?: boolean
  /**
   * Card width in px for the automatic layout (grid cells size their own).
   * @fr Largeur des cartes en px pour la disposition automatique ; dans une grille, chaque case donne la sienne.
   */
  nodeWidth?: string | number
  /**
   * Height budget in px for the automatic layout; a taller graph is scaled down. The legend adds its own height below this budget.
   * @fr Hauteur disponible en px pour la disposition automatique ; un graphe plus haut est réduit. La légende s'ajoute sous le diagramme, en plus de cette hauteur.
   */
  height?: string | number
  /**
   * Grid gaps as `row column` CSS lengths; they widen for the labels of the arrows, and narrow for the long words of the cards.
   * @fr Espaces de la grille, en longueurs CSS `rangée colonne` ; ils s'élargissent pour les libellés des flèches et se resserrent pour les mots longs des cartes.
   */
  gap?: string
  /**
   * Default edge route: curved, or orthogonal elbows.
   * @fr Tracé des liens par défaut : courbe, ou coudes à angle droit.
   */
  route?: 'curve' | 'orthogonal'
  /**
   * Card surface: `outlined`, a white card with a border, or `plain`.
   * @fr Surface des cartes : `outlined`, une carte blanche avec bordure, ou `plain`.
   */
  cards?: 'outlined' | 'plain'
  /**
   * Card shape for every `::Node`: pictogram above the text, or beside it.
   * @fr Forme des cartes de chaque `::Node` : pictogramme au-dessus du texte, ou à côté.
   */
  tiles?: 'column' | 'row'
  /**
   * Key of the codes the diagram uses, `code=meaning` separated by `|`: `dashed` for a dashed arrow, `solid` for a plain one, `planned` for a dashed card, `emphasis` for the accent card, `flow` for a data pill, or a color as `color` takes it: `dashed=Asynchronous message|planned=Target state`. Shown under the diagram with the slide.
   * @fr Légende des codes qu'emploie le diagramme, `code=sens` séparés par `|` : `dashed` pour une flèche en pointillés, `solid` pour une flèche pleine, `planned` pour une carte en pointillés, `emphasis` pour la carte d'accent, `flow` pour une pastille de données, ou une couleur comme la prend `color` : `dashed=Message asynchrone|planned=État visé`. Affichée sous le diagramme, avec la diapositive.
   */
  legend?: string
}

const props = withDefaults(defineProps<Props>(), {
  layout: 'grid',
  cols: 3,
  direction: 'LR',
  size: 'md',
  fragments: true,
  dim: true,
  nodeWidth: 200,
  height: 460,
  route: 'curve',
  cards: 'outlined',
  tiles: 'column',
})

defineSlots<{
  /**
   * The `::Node`, `::Edge` and `::Area` blocks.
   * @fr Les blocs `::Node`, `::Edge` et `::Area`.
   */
  default?: () => unknown
}>()

const root = ref<HTMLElement | null>(null)
const frame = ref<HTMLElement | null>(null)
const canvas = ref<HTMLElement | null>(null)
const svg = ref<SVGSVGElement | null>(null)
const svgLabels = ref<SVGSVGElement | null>(null)
const revealSync = inject(REVEAL_SYNC, undefined)

const nodes: DiagramNodeRegistration[] = []
const edges: DiagramEdgeRegistration[] = []
const areas: DiagramAreaRegistration[] = []
// The arrowhead of each diagram has its own name: a browser draws none from a slide it hides.
const arrowhead = useId()

provide(DIAGRAM, {
  fragments: props.fragments,
  tiles: props.tiles,
  registerNode: node => register(nodes, node),
  registerEdge: edge => register(edges, edge),
  registerArea: area => register(areas, area),
})

// The width the diagram was laid out for: a part that comes later asks for another layout.
let laidOutWidth = 0
function register<Part>(parts: Part[], part: Part) {
  parts.push(part)
  laidOutWidth = 0
}

// The measures of a drawing, in slide pixels: a line of small text, and half of it, the space around a label.
const LINE = 24
const CLEARANCE = LINE / 2

const columns = computed(() => Number(props.cols) || 3)
const rowCount = computed(() => Number(props.rows) || undefined)
const canvasStyle = ref<Record<string, string>>({})
const gap = ref<{ row: number, column: number }>()
const insets = ref({ top: 0, right: 0, bottom: 0, left: 0 })
const gridStyle = computed(() => ({
  gridTemplateColumns: props.columns ?? `repeat(${columns.value}, minmax(min-content, 1fr))`,
  gridTemplateRows: rowCount.value ? `repeat(${rowCount.value}, auto)` : undefined,
  gap: gap.value ? `${gap.value.row}px ${gap.value.column}px` : props.gap ?? `${LINE}px ${2 * LINE}px`,
  padding: [insets.value.top, insets.value.right, insets.value.bottom, insets.value.left].map(side => `${side}px`).join(' '),
}))
const scale = ref(1)

interface Box { left: number, top: number, width: number, height: number }
/** The part of an arrow that carries its label: a horizontal or a vertical run, or a line that goes across. */
type Run = 'horizontal' | 'vertical' | 'across'
interface Path {
  d: string
  label?: string
  lines: string[]
  lx: number
  ly: number
  run: Run
  dashed?: boolean
  arrow: boolean
  index: number
  /** Whether its label reaches past the top of its row. */
  rises: boolean
}
/** The line of an arrow, before its label takes its place. */
interface Route {
  e: DiagramEdgeRegistration
  d: string
  mid: Point
  run: Run
  /** Whether it leaves its first card by a side. */
  sideways: boolean
  /** Whether it runs beside the cards of a row, and not between two rows. */
  inRow: boolean
  /** The width between its cards. */
  room: number
  /** The height between its cards. */
  drop: number
  /** The top of the row it leaves. */
  rowTop: number
}

/** How the label of an arrow fits its diagram. */
interface LabelFit {
  lines: string[]
  /** Whether it stands above the cards of its row. */
  above: boolean
  /** How far it goes above the top of that row. */
  rise: number
  /** Whether something of the arrow stands in the middle of the space between two rows. */
  crosses: boolean
  /** The height the label lacks between two rows. */
  short: number
}
// The layout settles them with the gaps, and each drawing puts the labels in the room the gaps keep for them.
let labelFits = new Map<DiagramEdgeRegistration, LabelFit>()

const paths = ref<Path[]>([])
const plates = ref<(Box | null)[]>([])

function stepIndex(node: DiagramNodeRegistration) {
  return node.step ?? nodes.indexOf(node)
}

function edgeIndex(edge: DiagramEdgeRegistration) {
  if (edge.step !== undefined)
    return edge.step
  const from = nodes.find(n => n.id === edge.from)
  const to = nodes.find(n => n.id === edge.to)
  return Math.max(from ? stepIndex(from) : 0, to ? stepIndex(to) : 0)
}

function box(el: HTMLElement): Box {
  // Rects are measured under Reveal's transform; divide by the on-screen scale
  // of the canvas to get canvas-space coordinates.
  const c = canvas.value!.getBoundingClientRect()
  const k = c.width / canvas.value!.offsetWidth || 1
  const r = el.getBoundingClientRect()
  return { left: (r.left - c.left) / k, top: (r.top - c.top) / k, width: r.width / k, height: r.height / k }
}

/** Where the automatic layout keeps room for the label of each arrow. */
let labelPlaces: (Point | undefined)[] = []

function layoutAuto() {
  const cards = nodes.map(n => ({ id: n.id, width: n.el.offsetWidth, height: n.el.offsetHeight }))
  // The label of a line with elbows stands above it: its place counts that height on both sides of the line.
  const labelled = edges.map(({ from, to, label, route = props.route }) => ({ from, to, label: label ? { width: textWidth(label) + 2 * LINE, height: route === 'orthogonal' && props.direction === 'LR' ? 2 * labelHeight([label]) : LINE } : undefined }))
  const { corners, places, width, height } = rankedLayout(cards, labelled, props.direction)
  nodes.forEach((n, index) => {
    n.el.style.left = `${corners[index]!.left}px`
    n.el.style.top = `${corners[index]!.top}px`
  })
  labelPlaces = places
  const available = root.value!.offsetWidth
  const budget = Number(props.height) || height
  scale.value = Math.min(1, available / width, budget / height)
  canvasStyle.value = { width: `${width}px`, height: `${height}px`, transform: `scale(${scale.value})` }
  frame.value!.style.height = `${height * scale.value}px`
}

// A rounded elbow shows which way a line turns where it leaves or joins another one.
const ELBOW_RADIUS = 12

let labelText: CanvasRenderingContext2D

function readLabelFont() {
  const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(svgLabels.value!)
  labelText ??= document.createElement('canvas').getContext('2d')!
  labelText.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
}

/** The width of a text in the font of the labels. A canvas gives the same one at every scale of the slide, and leaves the page its layout. */
function textWidth(text: string): number {
  return Math.ceil(labelText.measureText(text).width)
}

/** The number of columns or of rows the grid has. */
function tracks(axis: 'gridTemplateColumns' | 'gridTemplateRows'): number {
  return getComputedStyle(canvas.value!)[axis].split(' ').length
}

/** How far a region goes above its cards, half of a title on its border included. */
function regionRise(regions: DiagramAreaRegistration[]): number {
  return Math.max(0, ...regions.map(({ title }) => title === 'band' ? 2 * LINE : title ? LINE + CLEARANCE : CLEARANCE))
}

/** Keeps the regions at the edge of the grid, and their titles, inside the diagram. */
function insetAreas() {
  const style = getComputedStyle(canvas.value!)
  const [cols, rows] = [tracks('gridTemplateColumns'), tracks('gridTemplateRows')]
  const inset = (areas: DiagramAreaRegistration[]) => areas.length ? CLEARANCE : 0
  const lower = areas.filter(({ row }) => row > 1)
  gap.value = {
    row: Math.max(Number.parseFloat(style.rowGap), lower.length ? regionRise(lower) + Math.min(areas.length, 2) * CLEARANCE : 0),
    column: Number.parseFloat(style.columnGap),
  }
  insets.value = {
    top: regionRise(areas.filter(({ row }) => row === 1)),
    right: inset(areas.filter(({ col, cols: across }) => col + across - 1 === cols)),
    bottom: inset(areas.filter(({ row, rows: down }) => row + down - 1 === rows)),
    left: inset(areas.filter(({ col }) => col === 1)),
  }
}

/** Widens the gaps between the columns until the label of an arrow, and the space around it, stand between its two cards. A column of cards keeps twice the width of a gap: a longer label breaks into lines. */
function widenColumns() {
  const labelled = arrowRoutes().filter(({ e, inRow }) => e.label && inRow)
  const missing = (width: (label: string) => number) =>
    Math.max(0, ...labelled.map(({ e, room }) => width(e.label!) + 2 * CLEARANCE - room))
  const { column } = gap.value!
  const widest = canvas.value!.offsetWidth / tracks('gridTemplateColumns') / 2
  gap.value!.column = Math.max(column, Math.min(widest, column + missing(textWidth)), column + missing(label => Math.max(...label.split(' ').map(textWidth))))
}

/** Widens the gaps between the rows, and the space above the first one, for the labels they hold and for those that rise from the row below. */
function widenRows() {
  const arrows = arrowRoutes().map(({ e, rowTop }) => ({ rowTop, ...labelFits.get(e)! }))
  const row = gap.value!.row + Math.max(0, ...arrows.map(({ short }) => short))
  const isFirst = (rowTop: number) => rowTop <= insets.value.top + 1
  const rise = (first: boolean) => Math.max(0, ...arrows.filter(({ rowTop }) => isFirst(rowTop) === first).map(arrow => arrow.rise))
  // What stands in the middle of the gap keeps clear of the labels that rise into it.
  const crossed = rise(false) > 0 && arrows.some(({ crosses }) => crosses)
  gap.value!.row = Math.max(row, rise(false) + CLEARANCE, crossed ? Math.max(row, LINE + CLEARANCE) + 2 * rise(false) : 0)
  insets.value.top = Math.max(insets.value.top, rise(true))
}

function anchor(b: Box, side: DiagramSide): Point {
  const cx = b.left + b.width / 2
  const cy = b.top + b.height / 2
  if (side === 'left')
    return [b.left, cy]
  if (side === 'right')
    return [b.left + b.width, cy]
  if (side === 'top')
    return [cx, b.top]
  return [cx, b.top + b.height]
}

// From the bottom line of a label up to the line above it.
function labelHeight(lines: string[]) {
  return lines.length * LINE + 2
}

/** Fits the label of each arrow between its cards, above them, or between two rows. */
function fitLabels() {
  // A label takes the width between its cards, or the width of a column when it stands between two rows or above the cards.
  const grid = props.layout === 'grid'
  const column = grid ? (canvas.value!.offsetWidth - insets.value.left - insets.value.right + (gap.value?.column ?? 0)) / tracks('gridTemplateColumns') - 2 * CLEARANCE : Infinity
  const fitted = arrowRoutes().map((route) => {
    const width = grid && route.inRow ? route.room - 2 * CLEARANCE + 1 : column
    const lines = route.e.label ? labelLines(route.e.label, width, textWidth) : []
    const widest = Math.max(0, ...lines.map(textWidth))
    // An elbow leaves its two rows half of the space each, and a line that leaves a card sideways carries a short label between the columns.
    const needed = (route.run === 'horizontal' ? 2 : lines.length) * LINE + (areas.length ? 3 : 1) * CLEARANCE
    const betweenRows = !route.inRow && route.drop > 0
    return {
      ...route,
      lines,
      onRow: grid && route.inRow && route.run === 'horizontal' && lines.length > 0,
      tooWide: widest > width,
      crosses: betweenRows && (route.run !== 'vertical' || lines.length > 0),
      short: betweenRows && lines.length && !(route.sideways && widest + 2 * CLEARANCE <= route.room) ? needed - route.drop : 0,
    }
  })
  // The labels of the rows go above the cards together, when one has a word too wide or too many lines.
  const raised = fitted.some(({ onRow, lines, tooWide, mid, rowTop }) =>
    onRow && (tooWide || (lines.length > 2 && rowTop - mid[1] + labelHeight(lines) > LINE + CLEARANCE)))
  labelFits = new Map(fitted.map(({ e, mid, rowTop, onRow, crosses, short, lines: between }) => {
    const above = raised && onRow
    const lines = above ? labelLines(e.label!, column, textWidth) : between
    const rise = onRow ? Math.max(0, (above ? regionRise(areas) : rowTop - mid[1]) + labelHeight(lines)) : 0
    return [e, { lines, above, rise, crosses, short }]
  }))
}

function placeLabel({ e, d, mid, run, rowTop }: Route, { lines, above, rise }: LabelFit): Path {
  const base = above ? rowTop - regionRise(areas) : mid[1]
  return {
    d,
    label: e.label,
    lines,
    lx: mid[0] + (run === 'vertical' ? CLEARANCE : 0),
    // The label sits above a horizontal run, right of a vertical one, and on a line that goes across.
    ly: run === 'horizontal' ? base - labelHeight(lines) + CLEARANCE : mid[1] - (lines.length - 1) * CLEARANCE,
    run,
    dashed: e.dashed,
    arrow: e.arrow !== false,
    index: edgeIndex(e),
    rises: rise > 0,
  }
}

function arrowRoutes(): Route[] {
  const cardOf = (n: DiagramNodeRegistration) => (n.el.querySelector('.picto-card') as HTMLElement) || n.el
  const boxes = new Map(nodes.map(n => [n.id, box(cardOf(n))]))
  return edges.flatMap((e, index): Route[] => {
    const a = boxes.get(e.from)
    const b = boxes.get(e.to)
    if (!a || !b)
      return []
    const dx = (b.left + b.width / 2) - (a.left + a.width / 2)
    const dy = (b.top + b.height / 2) - (a.top + a.height / 2)
    const horizontal = props.layout === 'auto' ? props.direction === 'LR' : Math.abs(dx) >= Math.abs(dy)
    const fromSide: DiagramSide = e.anchors?.[0] ?? (horizontal ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top'))
    const toSide: DiagramSide = e.anchors?.[1] ?? (horizontal ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom'))
    const s = anchor(a, fromSide)
    const t = anchor(b, toSide)
    const fromHorizontal = fromSide === 'left' || fromSide === 'right'
    const toHorizontal = toSide === 'left' || toSide === 'right'
    const route = e.route ?? props.route
    let d: string
    let mid: Point
    let run: Run = fromHorizontal && toHorizontal && Math.abs(s[1] - t[1]) < 1
      ? 'horizontal'
      : !fromHorizontal && !toHorizontal && Math.abs(s[0] - t[0]) < 1 ? 'vertical' : 'across'
    // Where the automatic layout keeps room for the label: the line runs from rank to rank through it.
    const via = props.layout === 'auto' && !e.anchors ? labelPlaces[index] : undefined
    if (route === 'orthogonal' && via) {
      // It turns beside its two cards, and runs straight where the label stands.
      const along = horizontal ? 0 : 1
      const turn = Math.sign(t[along] - s[along]) * 1.5 * CLEARANCE
      const at = (position: number, [x, y]: Point): Point => horizontal ? [position, y] : [x, position]
      const [first, last] = [s[along] + turn, t[along] - turn]
      d = roundedPath([s, at(first, s), at(first, via), at(last, via), at(last, t), t], ELBOW_RADIUS)
      mid = via
      run = horizontal ? 'horizontal' : 'across'
    }
    else if (route === 'orthogonal') {
      if (fromHorizontal && toHorizontal) {
        const mx = (s[0] + t[0]) / 2
        d = roundedPath([s, [mx, s[1]], [mx, t[1]], t], ELBOW_RADIUS)
        mid = [mx, (s[1] + t[1]) / 2]
      }
      else if (!fromHorizontal && !toHorizontal) {
        const my = (s[1] + t[1]) / 2
        d = roundedPath([s, [s[0], my], [t[0], my], t], ELBOW_RADIUS)
        mid = [(s[0] + t[0]) / 2, my]
        run = run === 'vertical' ? run : 'horizontal'
      }
      else if (fromHorizontal) {
        d = roundedPath([s, [t[0], s[1]], t], ELBOW_RADIUS)
        mid = [(s[0] + t[0]) / 2, s[1]]
        run = 'horizontal'
      }
      else {
        d = roundedPath([s, [s[0], t[1]], t], ELBOW_RADIUS)
        mid = [s[0], (s[1] + t[1]) / 2]
        run = 'vertical'
      }
    }
    else if (props.layout === 'auto' && !e.anchors) {
      const leg = (from: Point, to: Point) => {
        const [x, y] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
        return horizontal ? `C ${x} ${from[1]}, ${x} ${to[1]}, ${to[0]} ${to[1]}` : `C ${from[0]} ${y}, ${to[0]} ${y}, ${to[0]} ${to[1]}`
      }
      d = `M ${s[0]} ${s[1]} ${via ? `${leg(s, via)} ${leg(via, t)}` : leg(s, t)}`
      mid = via ?? [(s[0] + t[0]) / 2, (s[1] + t[1]) / 2]
      if (run === 'vertical' || Math.abs(mid[1] - s[1]) >= 1)
        run = 'across'
    }
    else {
      // Control points leave and enter perpendicular to the sides.
      const reach = Math.max(40, Math.hypot(t[0] - s[0], t[1] - s[1]) / 2)
      const out = (side: DiagramSide): Point => side === 'right' ? [reach, 0] : side === 'left' ? [-reach, 0] : side === 'bottom' ? [0, reach] : [0, -reach]
      const o1 = out(fromSide)
      const o2 = out(toSide)
      const c1: Point = [s[0] + o1[0], s[1] + o1[1]]
      const c2: Point = [t[0] + o2[0], t[1] + o2[1]]
      d = `M ${s[0]} ${s[1]} C ${c1[0]} ${c1[1]}, ${c2[0]} ${c2[1]}, ${t[0]} ${t[1]}`
      // Bezier point at t = 0.5.
      mid = [
        (s[0] + 3 * c1[0] + 3 * c2[0] + t[0]) / 8,
        (s[1] + 3 * c1[1] + 3 * c2[1] + t[1]) / 8,
      ]
    }
    const drop = Math.max(b.top - a.top - a.height, a.top - b.top - b.height)
    const inRow = fromHorizontal && (run === 'horizontal' || drop <= 0)
    // Cards of unequal heights move the middle of a line that joins their sides: its label keeps the middle of the space between the two rows.
    if (!inRow && fromHorizontal && toHorizontal && !via)
      mid[1] = (Math.max(a.top, b.top) + Math.min(a.top + a.height, b.top + b.height)) / 2
    return [{
      e,
      d,
      mid,
      run,
      sideways: fromHorizontal,
      inRow,
      room: Math.abs(t[0] - s[0]),
      drop,
      rowTop: toHorizontal ? Math.min(a.top, b.top) : a.top,
    }]
  })
}

function draw() {
  paths.value = arrowRoutes().flatMap((route) => {
    const fit = labelFits.get(route.e)
    return fit ? [placeLabel(route, fit)] : []
  })
  const viewBox = `0 0 ${canvas.value!.offsetWidth} ${canvas.value!.offsetHeight}`
  svg.value?.setAttribute('viewBox', viewBox)
  svgLabels.value?.setAttribute('viewBox', viewBox)
}

// Reveal marks the fragments it knew when the slide was shown; an edge drawn
// later follows the state of its two cards.
function syncEdgeVisibility() {
  if (!props.fragments)
    return
  const lines = svg.value?.querySelectorAll<SVGGElement>('.diagram__edge') ?? []
  const labels = svgLabels.value?.querySelectorAll<SVGGElement>('.diagram__edge') ?? []
  edges.forEach((e, i) => {
    const from = nodes.find(n => n.id === e.from)?.el
    const to = nodes.find(n => n.id === e.to)?.el
    if (!from || !to)
      return
    const shown = from.classList.contains('visible') && to.classList.contains('visible')
    lines[i]?.classList.toggle('visible', shown)
    labels[i]?.classList.toggle('visible', shown)
  })
}

// A label that a line goes through, its own or another, or that stands on the border of a
// region or on a dark slide, takes a plate measured here, which keeps it readable. `getBBox`
// throws on a slide Reveal is not showing, so the measurement waits for a laid-out slide.
function measurePlates() {
  if (!svgLabels.value || !root.value?.offsetWidth) {
    plates.value = []
    return
  }
  const labelled = paths.value.filter(p => p.label)
  const texts = svgLabels.value.querySelectorAll<SVGTextElement>('text')
  const boxes = new Map<number, Box>()
  const style = getComputedStyle(root.value)
  const dark = style.getPropertyValue('--text-default') !== style.getPropertyValue('--on-surface-default')
  const points = [...svg.value!.querySelectorAll<SVGPathElement>('.diagram__edge > path')].flatMap((line) => {
    const length = line.getTotalLength()
    return Array.from({ length: Math.ceil(length / 6) }, (_, i) => line.getPointAtLength(i * 6))
  })
  labelled.forEach((p, i) => {
    const text = texts[i]
    if (!text)
      return
    try {
      const b = text.getBBox()
      // The box of the font goes past its letters.
      const crossed = () => points.some(({ x, y }) => x > b.x && x < b.x + b.width && y > b.y + 3 && y < b.y + b.height - 3)
      if (b.width && (dark || (areas.length && p.rises) || crossed()))
        boxes.set(paths.value.indexOf(p), { left: b.x - 6, top: b.y, width: b.width + 12, height: b.height })
    }
    catch {
      // The slide has no layout yet; the next draw measures it.
    }
  })
  plates.value = paths.value.map((_, i) => boxes.get(i) ?? null)
}

let lastPaths = ''
function drawAndSync() {
  draw()
  const serialized = JSON.stringify(paths.value)
  if (serialized === lastPaths)
    return
  lastPaths = serialized
  nextTick(() => {
    measurePlates()
    syncEdgeVisibility()
    revealSync?.()
  })
}

async function layoutGrid() {
  gap.value = undefined
  await nextTick()
  insetAreas()
  await nextTick()
  widenColumns()
  await nextTick()
  // A word too long for its card widens its column: the gaps between the columns give back what the grid takes past the slide.
  const excess = canvas.value!.scrollWidth - canvas.value!.offsetWidth
  if (excess > 0) {
    gap.value!.column = Math.max(CLEARANCE, gap.value!.column - excess / Math.max(1, tracks('gridTemplateColumns') - 1))
    await nextTick()
  }
  fitLabels()
  widenRows()
}

// Reveal keeps slides out of view at zero width; the layout waits for the
// slide to get its size and runs again when that size changes.
async function layOut() {
  if (!root.value?.offsetWidth)
    return
  await document.fonts.ready
  const width = root.value?.offsetWidth ?? 0
  if (width === 0)
    return
  if (width !== laidOutWidth) {
    laidOutWidth = width
    readLabelFont()
    if (props.layout === 'grid') {
      await layoutGrid()
    }
    else {
      layoutAuto()
      fitLabels()
    }
    await nextTick()
  }
  if (canvas.value)
    drawAndSync()
}

let observer: ResizeObserver | null = null
let latest = Promise.resolve()

// A layout waits for the page between its steps: the next one starts after it.
function relayout() {
  latest = latest.then(layOut, layOut)
}

onMounted(async () => {
  await nextTick()
  for (const n of nodes) {
    if (props.fragments) {
      n.el.classList.add('fragment')
      n.el.dataset.fragmentIndex = String(stepIndex(n))
    }
  }
  relayout()
  observer = new ResizeObserver(() => relayout())
  if (root.value)
    observer.observe(root.value)
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div
    ref="root"
    class="diagram"
    :class="[`diagram--${layout}`, `diagram--${size}`, `diagram--cards-${cards}`, { 'diagram--dim': dim }]"
    :style="{ '--diagram-node-width': `${nodeWidth}px` }"
  >
    <div
      ref="frame"
      class="diagram__frame"
    >
      <div
        ref="canvas"
        class="diagram__canvas"
        :style="layout === 'grid' ? gridStyle : canvasStyle"
      >
        <svg
          ref="svg"
          class="diagram__edges"
          aria-hidden="true"
        >
          <defs>
            <marker
              :id="arrowhead"
              viewBox="0 0 10 10"
              refX="10"
              refY="5"
              markerWidth="12"
              markerHeight="12"
              markerUnits="userSpaceOnUse"
              orient="auto-start-reverse"
            >
              <path
                d="M 0 0 L 10 5 L 0 10 z"
                fill="currentColor"
              />
            </marker>
          </defs>
          <g
            v-for="(p, i) in paths"
            :key="i"
            class="diagram__edge"
            :class="{ 'fragment': fragments, 'diagram__edge--dashed': p.dashed }"
            :data-fragment-index="fragments ? p.index : undefined"
          >
            <path
              :d="p.d"
              :marker-end="p.arrow ? `url(#${arrowhead})` : undefined"
            />
          </g>
        </svg>
        <slot />
        <!-- Cards carry a Reveal fragment, whose opacity puts them in the same
             paint layer as the arrows and above them in document order. The
             labels ride in a second layer after the cards so they stay legible
             when a gap is narrower than the words. -->
        <svg
          ref="svgLabels"
          class="diagram__edges diagram__edges--labels"
          aria-hidden="true"
        >
          <g
            v-for="(p, i) in paths"
            :key="i"
            class="diagram__edge"
            :class="{ fragment: fragments }"
            :data-fragment-index="fragments ? p.index : undefined"
          >
            <rect
              v-if="plates[i]"
              class="diagram__label-plate"
              :x="plates[i]!.left"
              :y="plates[i]!.top"
              :width="plates[i]!.width"
              :height="plates[i]!.height"
            />
            <text
              v-if="p.label"
              :x="p.lx"
              :y="p.ly"
              :text-anchor="p.run === 'vertical' ? 'start' : 'middle'"
              dominant-baseline="middle"
            >
              <tspan
                v-for="(line, l) in p.lines"
                :key="l"
                :x="p.lx"
                :y="p.ly + l * LINE"
              >{{ line }}</tspan>
            </text>
          </g>
        </svg>
      </div>
    </div>
    <SchemaLegend :entries="legend" />
  </div>
</template>

<style scoped>
.diagram {
  /* The lines and the planned card, which the legend draws too. */
  --schema-stroke: 2px;
  --schema-dash: 6 6;
  --schema-planned: 2px dashed;
  /* The regions reach half a line past their cards, and a title band takes two. */
  --diagram-area-inset: 12px;
  --diagram-area-header: 48px;
  position: relative;
  width: 100%;
  margin: 0;
}

/* The titles, the captions and the labels take the small text of the slide; the
   weight sets a title apart, and its size at `lg`. */
.diagram--xs { --scheme-picto: 2.5em; --schema-text: 1em; font-size: max(0.6667em, 16px); }
.diagram--sm { --scheme-picto: 3em; --schema-text: 1em; font-size: var(--text-small); }
.diagram--md { --scheme-picto: 5.3333em; --schema-text: 1em; font-size: var(--text-small); }
.diagram--lg { --scheme-picto: 6em; --schema-text: var(--text-small); font-size: 1em; }

.diagram :deep(.picto-card) {
  padding: 0.6667em;
  gap: 0.3333em;
}

.diagram__canvas {
  position: relative;
  transform-origin: 0 0;
}

.diagram--grid .diagram__canvas {
  display: grid;
  align-items: center;
}

/* Paint order, bottom up: the regions, the lines, the cards, the labels. */
.diagram__edges {
  position: absolute;
  z-index: 1;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  color: var(--accent);
}

.diagram__edge path {
  fill: none;
  stroke: currentColor;
  stroke-width: var(--schema-stroke);
}

.diagram__edge--dashed path {
  stroke-dasharray: var(--schema-dash);
}

.diagram__edges--labels {
  z-index: 3;
  font-size: var(--schema-text);
  fill: var(--on-surface-default);
}

.diagram__label-plate {
  fill: var(--surface);
}

.diagram :deep(.diagram-node) {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
}

.diagram--auto :deep(.diagram-node) {
  position: absolute;
  width: var(--diagram-node-width);
}

.diagram--auto :deep(.picto-card),
.diagram--grid :deep(.picto-card) {
  width: 100%;
}

/* The cards of a row share its height, so their edges line up. */
.diagram--grid :deep(.diagram-node:not(.diagram-node--flow, .diagram-node--plain)) {
  align-self: stretch;
  align-items: stretch;
}

.diagram--grid :deep(.diagram-node:not(.diagram-node--entity) .picto-card:not(.picto-card--row)) {
  justify-content: center;
}

/* A card that paints its own surface sets its text and its accent from the surface tokens. */
.diagram--cards-outlined :deep(.picto-card) {
  background: var(--surface);
  --text-title: var(--on-surface-title);
  --text-default: var(--on-surface-default);
  --text-mention: var(--on-surface-mention);
  --accent: var(--on-surface-accent);
  border: 1px solid var(--accent-line);
  text-shadow: none;
}

.diagram--cards-outlined :deep(.picto-card--planned) {
  border: var(--schema-planned) var(--accent);
}

.diagram--dim:has(.current-fragment) :deep(.fragment.visible:not(.current-fragment)) {
  opacity: 0.55;
  transition: opacity 0.3s ease;
}

/* The current card turns its own border to the accent and thickens it outward,
   so it keeps a single outline; a planned card keeps its dashes alone. */
.diagram :deep(.diagram-node.current-fragment .picto-card) {
  background: var(--accent-bg);
  --text-title: var(--on-surface-title);
  --text-default: var(--on-surface-default);
  --text-mention: var(--on-surface-mention);
  --accent: var(--on-surface-accent);
  text-shadow: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 1px var(--accent);
}

.diagram :deep(.diagram-node.current-fragment .picto-card--planned) {
  box-shadow: none;
}
</style>
