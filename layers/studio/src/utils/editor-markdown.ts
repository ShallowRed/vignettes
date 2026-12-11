import { markdown } from '@codemirror/lang-markdown'
import { BLOCK_CLOSE_RE, BLOCK_OPEN_RE, isYamlHeadEdge } from '@vignettes/core/deck'
import { CODE_LANGUAGES } from './editor-code-languages'

// The types of @lezer/markdown, read through @codemirror/lang-markdown, which depends on it.
type MarkdownConfig = Exclude<NonNullable<NonNullable<Parameters<typeof markdown>[0]>['extensions']>, readonly unknown[]>
type BlockParser = Exclude<NonNullable<MarkdownConfig['parseBlock']>[number], string>
type BlockContext = Parameters<NonNullable<BlockParser['parse']>>[0]
type Line = Parameters<NonNullable<BlockParser['parse']>>[1]

const lineText = (line: Line) => line.text.slice(line.basePos)
const isBlockLine = (text: string) => BLOCK_OPEN_RE.test(text) || BLOCK_CLOSE_RE.test(text)

/** Reads the YAML head of a block written at `indent`, from its opening `---` to its closing one or the end of the text. */
function readYamlHead(cx: BlockContext, line: Line, indent: number) {
  const from = cx.lineStart + line.pos
  let to = cx.lineStart + line.text.length
  while (cx.nextLine()) {
    to = cx.lineStart + line.text.length
    if (isYamlHeadEdge(lineText(line), indent)) {
      cx.nextLine()
      break
    }
  }
  cx.addElement(cx.elt('MdcYamlHead', from, to))
}

/**
 * A line that opens or closes an MDC block, and the YAML head that follows an
 * opening line, are blocks of their own, as remark-mdc reads them: a `---` line
 * after them is not a setext underline.
 */
const mdcBlocks: MarkdownConfig = {
  defineNodes: [
    { name: 'MdcBlockLine', block: true },
    { name: 'MdcYamlHead', block: true },
  ],
  parseBlock: [{
    name: 'MdcBlockLine',
    before: 'IndentedCode',
    parse(cx, line) {
      const text = lineText(line)
      if (!isBlockLine(text))
        return false
      cx.addElement(cx.elt('MdcBlockLine', cx.lineStart + line.pos, cx.lineStart + line.text.length))
      const open = BLOCK_OPEN_RE.exec(text)
      if (cx.nextLine() && open && isYamlHeadEdge(lineText(line), open[1]!.length))
        readYamlHead(cx, line, open[1]!.length)
      return true
    },
    endLeaf: (_cx, line) => isBlockLine(lineText(line)),
  }],
}

/** The markdown language of the deck pane. */
export function deckLanguage() {
  return markdown({ codeLanguages: CODE_LANGUAGES, extensions: [mdcBlocks] })
}
