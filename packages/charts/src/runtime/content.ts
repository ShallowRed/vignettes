/**
 * The text of the CSV block of `::Chart`, read from the VNodes of its slot: MDC
 * renders a fenced code block as a `pre` holding its text in the prop `code`
 * and its language in `language`. Read in the render, it works in the server
 * render too. MDC turns the tabs of a code block into spaces, so the data is
 * CSV only.
 */
export function chartCodeBlock(nodes: unknown): string | undefined {
  if (!nodes || typeof nodes !== 'object')
    return undefined
  for (const node of Array.isArray(nodes) ? nodes : [nodes]) {
    const vnode = node as { props?: { code?: unknown, language?: unknown } | null, children?: unknown } | null | undefined
    const props = vnode?.props
    if (typeof props?.code === 'string' && props.language === 'csv')
      return props.code
    const found = chartCodeBlock(vnode?.children)
    if (found)
      return found
  }
  return undefined
}
