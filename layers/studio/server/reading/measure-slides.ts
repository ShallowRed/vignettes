import type { Slide } from '@vignettes/core/deck'

interface TreeNode { tag?: string, props?: Record<string, unknown>, children?: TreeNode[] }

/**
 * The elements and the texts of the slides, the colored pieces of their code
 * included, and the depth of the deepest one. Each cell of a CSV block counts
 * too: a chart draws them as a table.
 */
export function measureSlides(slides: readonly Slide[]): { nodes: number, depth: number } {
  const slidesLeft = [...slides]
  const left: [node: TreeNode, depth: number][] = []
  for (let slide = slidesLeft.pop(); slide; slide = slidesLeft.pop()) {
    slidesLeft.push(...(slide.verticalSlides ?? []))
    for (const tree of [slide.header, slide.pretitle, slide.subtitle, slide.body] as (TreeNode | undefined)[]) {
      for (const node of tree?.children ?? (tree ? [tree] : []))
        left.push([node, 1])
    }
  }
  let nodes = 0
  let deepest = 0
  for (let next = left.pop(); next; next = left.pop()) {
    const [node, depth] = next
    nodes++
    deepest = Math.max(deepest, depth)
    if (node.tag === 'pre' && node.props?.language === 'csv')
      nodes += String(node.props.code).match(/[,;\t\n]/g)?.length ?? 0
    for (const child of node.children ?? [])
      left.push([child, depth + 1])
  }
  return { nodes, depth: deepest }
}
