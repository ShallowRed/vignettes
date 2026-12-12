import type { BlockContext, Element, Line, MarkdownConfig } from '@lezer/markdown'
import { markdown } from '@codemirror/lang-markdown'
import { tags } from '@lezer/highlight'
import { BLOCK_CLOSE_RE, BLOCK_OPEN_RE, isYamlHeadEdge } from '@vignettes/core/deck'
import { CODE_LANGUAGES } from './editor-code-languages'

// The expressions of the core test the whole line, as `walk` does: a block written
// after a list marker or a quote mark is not a block.
const isBlockLine = (text: string) => BLOCK_OPEN_RE.test(text) || BLOCK_CLOSE_RE.test(text)

const edge = (cx: BlockContext, line: Line) => cx.elt('MdcYamlEdge', cx.lineStart + line.pos, cx.lineStart + line.text.length)

/** Reads the YAML head of a block written at `indent`, from its opening `---` to its closing one or the end of the text. */
function readYamlHead(cx: BlockContext, line: Line, indent: number) {
  const from = cx.lineStart + line.pos
  let to = cx.lineStart + line.text.length
  const edges: Element[] = [edge(cx, line)]
  while (cx.nextLine()) {
    to = cx.lineStart + line.text.length
    if (isYamlHeadEdge(line.text, indent)) {
      edges.push(edge(cx, line))
      cx.nextLine()
      break
    }
  }
  cx.addElement(cx.elt('MdcYamlHead', from, to, edges))
}

/**
 * A line that opens or closes an MDC block, and the YAML head that follows an
 * opening line, are blocks of their own, as remark-mdc reads them: a `---` line
 * after them is not a setext underline. The `---` lines of a head are separators.
 */
const mdcBlocks: MarkdownConfig = {
  defineNodes: [
    { name: 'MdcBlockLine', block: true },
    { name: 'MdcYamlHead', block: true },
    { name: 'MdcYamlEdge', style: tags.contentSeparator },
  ],
  parseBlock: [{
    name: 'MdcBlockLine',
    before: 'IndentedCode',
    parse(cx, line) {
      if (!isBlockLine(line.text))
        return false
      cx.addElement(cx.elt('MdcBlockLine', cx.lineStart + line.pos, cx.lineStart + line.text.length))
      const open = BLOCK_OPEN_RE.exec(line.text)
      if (cx.nextLine() && open && isYamlHeadEdge(line.text, open[1]!.length))
        readYamlHead(cx, line, open[1]!.length)
      return true
    },
    endLeaf: (_cx, line) => isBlockLine(line.text),
  }],
}

/** The markdown language of the deck pane. */
export function deckLanguage() {
  return markdown({ codeLanguages: CODE_LANGUAGES, extensions: [mdcBlocks] })
}
