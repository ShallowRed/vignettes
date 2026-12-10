import type { Heading, Nodes, Root } from 'mdast'

const ID = /\s*\{#([\w-]+)\}\s*$/

/**
 * A remark plugin that reads `{#id}` at the end of a heading: it removes it
 * from the text and gives the heading this id, which MDC keeps for the
 * heading and its entry in the table of contents. A page names a heading
 * with the same id in each language, so that one address leads to it.
 */
export default function headingId() {
  return (tree: Root) => visit(tree)
}

function visit(node: Nodes): void {
  if (node.type === 'heading')
    setId(node)
  else if ('children' in node)
    node.children.forEach(visit)
}

function setId(heading: Heading): void {
  const last = heading.children.at(-1)
  if (last?.type !== 'text')
    return
  const match = ID.exec(last.value)
  if (!match)
    return
  last.value = last.value.slice(0, match.index)
  heading.data = { ...heading.data, hProperties: { ...heading.data?.hProperties, id: match[1] } }
}
