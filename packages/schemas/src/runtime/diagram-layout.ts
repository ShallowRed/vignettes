import type { Point } from './diagram-route.ts'
import dagre from '@dagrejs/dagre'

export interface RankedCard {
  id?: string
  width: number
  height: number
}

export interface RankedArrow {
  from: string
  to: string
  /** The size of its label, which keeps the cards apart. */
  label?: { width: number, height: number }
}

/** The lines of a label that has `room` between two cards. A word alone may go past it. */
export function labelLines(label: string, room: number, widthOf: (text: string) => number): string[] {
  const lines: string[] = []
  for (const word of label.split(' ')) {
    const line = lines.length ? `${lines.at(-1)} ${word}` : word
    if (lines.length && widthOf(line) <= room)
      lines[lines.length - 1] = line
    else
      lines.push(word)
  }
  return lines
}

export interface RankedLayout {
  /** The top left corner of each card, in the order of the cards. */
  corners: { left: number, top: number }[]
  /** The middle of the place each label keeps, in the order of the arrows. */
  places: (Point | undefined)[]
  width: number
  height: number
}

/**
 * Where dagre places the cards of a `layout="auto"` diagram, ranked along
 * `direction` by the arrows. A card without an `id`, or with the `id` of an
 * earlier card, takes a place of its own; an arrow ranks the cards when both
 * its ends name one, and the rank it crosses leaves its label its width.
 */
export function rankedLayout(cards: readonly RankedCard[], arrows: readonly RankedArrow[], direction: 'LR' | 'TB'): RankedLayout {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: direction, nodesep: 36, ranksep: 48 })
  g.setDefaultEdgeLabel(() => ({}))
  const named = new Map<string, string>()
  cards.forEach((card, index) => {
    g.setNode(String(index), { width: card.width, height: card.height })
    if (card.id && !named.has(card.id))
      named.set(card.id, String(index))
  })
  for (const arrow of arrows) {
    const from = named.get(arrow.from)
    const to = named.get(arrow.to)
    if (from && to)
      g.setEdge(from, to, arrow.label ? { ...arrow.label, labelpos: 'c' } : {})
  }
  dagre.layout(g)
  const { width = 0, height = 0 } = g.graph()
  return {
    corners: cards.map((_, index) => {
      const place = g.node(String(index))
      return { left: place.x - place.width / 2, top: place.y - place.height / 2 }
    }),
    places: arrows.map((arrow) => {
      const place = arrow.label && g.edge(named.get(arrow.from) ?? '', named.get(arrow.to) ?? '')
      return place ? [place.x, place.y] : undefined
    }),
    width,
    height,
  }
}
