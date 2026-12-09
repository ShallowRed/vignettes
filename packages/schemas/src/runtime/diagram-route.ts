export type Point = [number, number]

/**
 * SVG path through `points`, joined by straight runs, with each corner rounded
 * by `radius`. A corner takes at most half of each run it joins, so two corners
 * share a short run and the last run keeps a straight part for the arrowhead.
 */
export function roundedPath(points: Point[], radius: number): string {
  const stops = points.filter((point, index) => {
    const previous = points[index - 1]
    return !previous || point[0] !== previous[0] || point[1] !== previous[1]
  })
  const [first, ...rest] = stops
  if (!first)
    return ''
  let d = `M ${first[0]} ${first[1]}`
  rest.forEach((corner, index) => {
    const from = stops[index]!
    const to = rest[index + 1]
    if (!to) {
      d += ` L ${corner[0]} ${corner[1]}`
      return
    }
    const inLength = Math.hypot(corner[0] - from[0], corner[1] - from[1])
    const outLength = Math.hypot(to[0] - corner[0], to[1] - corner[1])
    const r = Math.min(radius, inLength / 2, outLength / 2)
    const before: Point = [corner[0] - (corner[0] - from[0]) / inLength * r, corner[1] - (corner[1] - from[1]) / inLength * r]
    const after: Point = [corner[0] + (to[0] - corner[0]) / outLength * r, corner[1] + (to[1] - corner[1]) / outLength * r]
    d += ` L ${before[0]} ${before[1]} Q ${corner[0]} ${corner[1]} ${after[0]} ${after[1]}`
  })
  return d
}
