import type { Input, PartialParse } from '@lezer/common'
import type { BlockContext, Element, Line, MarkdownConfig } from '@lezer/markdown'
import { markdown } from '@codemirror/lang-markdown'
import { yamlLanguage } from '@codemirror/lang-yaml'
import { defineLanguageFacet, Language, languageDataProp, LanguageSupport } from '@codemirror/language'
import { NodeSet, NodeType, parseMixed, Parser, Tree } from '@lezer/common'
import { styleTags, tags } from '@lezer/highlight'
import { Strikethrough } from '@lezer/markdown'
import { BLOCK_CLOSE_RE, BLOCK_OPEN_RE, frontmatterSource, isYamlHeadEdge } from '@vignettes/core/deck'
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

const deckData = defineLanguageFacet()

const deckNodes = new NodeSet([
  NodeType.define({ id: 0, name: 'Deck', top: true, props: [[languageDataProp, deckData]] }),
  NodeType.define({ id: 1, name: 'Frontmatter' }),
  NodeType.define({ id: 2, name: 'FrontmatterEdge' }),
  NodeType.define({ id: 3, name: 'FrontmatterContent' }),
  NodeType.define({ id: 4, name: 'Body' }),
]).extend(styleTags({ FrontmatterEdge: tags.contentSeparator }))
const [deckType, frontmatterType, edgeType, contentType, bodyType] = deckNodes.types as [NodeType, NodeType, NodeType, NodeType, NodeType]

const leaf = (type: NodeType, length: number) => new Tree(type, [], [], length)

/**
 * The frontmatter and the body of a deck, where the core reads them: a frontmatter
 * left open is no frontmatter, and its lines belong to the body. `yamlFrontmatter`
 * of @codemirror/lang-yaml mounts the languages the same way, but it reads a
 * frontmatter left open as YAML down to the end of the deck.
 */
function deckTree(text: string): Tree {
  const source = frontmatterSource(text)
  const body = leaf(bodyType, text.length - source.length)
  if (!source)
    return new Tree(deckType, [body], [0], text.length)
  const head = source.replace(/\n$/, '')
  const contentFrom = head.indexOf('\n') + 1
  const closeFrom = head.length - 3
  const frontmatter = new Tree(
    frontmatterType,
    [leaf(edgeType, 3), leaf(contentType, closeFrom - contentFrom), leaf(edgeType, 3)],
    [0, contentFrom, closeFrom],
    head.length,
  )
  return new Tree(deckType, [frontmatter, body], [0, source.length], text.length)
}

class DeckParse implements PartialParse {
  parsedPos: number
  stoppedAt: number | null = null
  constructor(private readonly input: Input) {
    this.parsedPos = input.length
  }

  advance() {
    return deckTree(this.input.read(0, this.input.length))
  }

  stopAt(pos: number) {
    this.stoppedAt = pos
  }
}

/** Reads the frontmatter of a deck as YAML and its body with `body`. */
class DeckParser extends Parser {
  private readonly nest
  constructor(body: Parser) {
    super()
    this.nest = parseMixed((node) => {
      if (node.from === node.to)
        return null
      return node.type === contentType ? { parser: yamlLanguage.parser } : node.type === bodyType ? { parser: body } : null
    })
  }

  createParse(input: Input, fragments: Parameters<Parser['createParse']>[1], ranges: Parameters<Parser['createParse']>[2]) {
    return this.nest(new DeckParse(input), input, fragments, ranges)
  }
}

/** The language of the deck pane: the frontmatter in YAML, the slides in markdown. */
export function deckLanguage() {
  const body = markdown({ codeLanguages: CODE_LANGUAGES, extensions: [mdcBlocks, Strikethrough] })
  return new LanguageSupport(new Language(deckData, new DeckParser(body.language.parser), [], 'deck'), body.support)
}
