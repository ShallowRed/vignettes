import { frontmatterLineCount } from './frontmatter.ts'

/**
 * The reading of a deck's markdown, line by line, that the modules of the format
 * share: `walk` follows fenced code and the MDC blocks, `scan` classifies each
 * line, `proseLines` blanks the inline code, `blockAttributes` reads a `{…}` block.
 */

// A backtick after the backticks makes the line inline code.
export const FENCE_RE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/
export const BLOCK_OPEN_RE = /^(\s*)(:{2,})([a-z][\w-]*)/i
export const BLOCK_CLOSE_RE = /^\s*(:{2,})\s*$/
// The line that opens or closes the YAML head of a block, as remark-mdc reads it:
// at the indent of the block, a dash, then dashes and spaces, three or more.
const YAML_HEAD_RE = /^([ \t]*)-[- \t]{2,}$/
export const ATX_RE = /^ {0,3}(#{1,6})(?:[ \t]|$)/
export const THEMATIC_BREAK_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
export const SETEXT_H1_RE = /^ {0,3}=+[ \t]*$/
export const SETEXT_H2_RE = /^ {0,3}-+[ \t]*$/
// Lines that open a block other than a paragraph, so no setext underline lifts
// them: a quote, a table, a heading, a list item, an html comment, an html
// block tag and a line of html tags alone.
const HTML_BLOCK_TAGS = 'address|article|aside|blockquote|details|div|dl|figure|footer|header|hr|li|main|nav|ol|p|pre|section|table|ul|h[1-6]'
// The marker of a list item: a bullet or a number.
export const LIST_MARKER = '(?:[-*+]|\\d{1,9}[.)])'
export const OTHER_BLOCK_RE = new RegExp(`^ {0,3}(?:[>|]|#{1,6}(?:[ \\t]|$)|${LIST_MARKER}(?:[ \\t]|$)|<!--|<\\/?(?:${HTML_BLOCK_TAGS})(?:[\\s/>]|$)|(?:<\\/?[a-z][\\w-]*(?:\\s[^>]*)?>\\s*)+$)`, 'i')

export const LINK_DEFINITION_RE = /^ {0,3}\[[^\]^][^\]]*\]:\s*\S/
// A line that holds an image alone, with its address, its title and its MDC attributes.
export const MARKDOWN_IMAGE_LINE_RE = /^\s*!\[([^\]]*)\]\(\s*<?([^\s<>)]+)>?([ \t][^)]*)?\)(?:\{([^{}]*)\})?\s*$/
// A line that holds a component alone, with its label and its attributes.
export const COMPONENT_LINE_RE = /^\s*(:+)([a-z][\w-]*)(\[[^\]]*\])?(?:\{([^{}]*)\})?\s*$/i

type Kind = 'blank' | 'nested' | 'text' | 'h1' | 'h2' | 'h3' | 'break'

export interface ScannedLine {
  /** 0-based index in the whole document. */
  index: number
  kind: Kind
  /** The line as written, without a trailing carriage return. */
  text: string
  /** For a setext heading, the first line of the paragraph it lifts. */
  from?: number
}

function isFenceClose(line: string, fence: string): boolean {
  const match = FENCE_RE.exec(line)
  return Boolean(match && match[1]![0] === fence[0] && match[1]!.length >= fence.length && !line.slice(match[0].length).trim())
}

const indentOf = (text: string) => text.length - text.trimStart().length

/** The line without its indent, up to `column`: MDC reads the content of a block from the column where the block opens. */
export function fromColumn(text: string, column: number): string {
  return column ? text.slice(Math.min(column, indentOf(text))) : text
}

/** A block that a `::Name` line opens, placed by that line. */
export interface OpenBlock {
  name: string
  /** The colons that open the block, which its closing line repeats. */
  colons: string
  /** 1-based line in the whole document. */
  line: number
  /** 0-based column of `::Name`, and its length. */
  column: number
  length: number
}

interface WalkedLine {
  /** 0-based index in the whole document. */
  index: number
  /** The line as written, without a trailing carriage return. */
  text: string
  /** The line belongs to fenced code, its fences included. */
  code: boolean
  /** The line is the fence that opens fenced code, or the one that closes it. */
  fence?: 'open' | 'close'
  /** The line belongs to fenced code, to an MDC block, its opening and closing lines included, or to a comment of several lines. */
  nested: boolean
  /**
   * The line belongs to the YAML head of the innermost open block, its `---` lines
   * included: the lines between two `---` right after the line that opens the
   * block. No fence, block line or prose is read there.
   */
  yaml?: true
  /**
   * The line belongs to an HTML comment that starts its line and has an end. No
   * heading is read there and, outside the blocks, no fence or opening line of a
   * block.
   */
  comment?: true
  /** The blocks still open once the line is read, until the walk reads the next line. */
  open: readonly OpenBlock[]
}

/** The line opens or closes the YAML head of a block written at `indent`. */
export function isYamlHeadEdge(text: string, indent: number): boolean {
  const match = YAML_HEAD_RE.exec(text)
  return Boolean(match && match[1]!.length === indent)
}

/**
 * Where the fenced code ends that the line `index` opens further than the
 * three spaces of `FENCE_RE`, as in a list item: at a closing fence, before a
 * line that leaves the item. Without one, `closed`
 * is false and `end` is the line where the search stops.
 */
function indentedFence(lines: readonly string[], index: number): { ticks: string, column: number, end: number, closed: boolean } | undefined {
  const column = indentOf(lines[index]!)
  const ticks = FENCE_RE.exec(lines[index]!.slice(column))?.[1]
  if (!ticks)
    return undefined
  let end = index + 1
  for (; end < lines.length; end++) {
    const text = lines[end]!
    if (text.trim() && indentOf(text) < Math.max(1, column - 3))
      break
    if (isFenceClose(fromColumn(text, column), ticks))
      return { ticks, column, end, closed: true }
  }
  return { ticks, column, end, closed: false }
}

// A comment further than its margin may belong to a list item, whose end it follows: it is read as text.
const COMMENT_BLOCK_RE = /^<!--/
// Markdown also closes a comment at `<!-->`.
const COMMENT_OPEN_LENGTH = 2

/**
 * The line where the HTML comment ends that starts the line `index`, that of
 * its `-->`. None when another comment opens before it, or when text follows it,
 * as in the arrow of a diagram: a forgotten `-->` hides the end of its slide,
 * and not the slides that follow.
 */
function commentEnd(lines: readonly string[], index: number): number | undefined {
  const opening = lines[index]!
  if (opening.includes('-->', opening.indexOf('<!--') + COMMENT_OPEN_LENGTH))
    return index
  for (let end = index + 1; end < lines.length; end++) {
    const [comment = '', after] = lines[end]!.split('-->', 2)
    if (comment.includes('<!--') || after?.trim())
      return undefined
    if (after !== undefined)
      return end
  }
  return undefined
}

/**
 * Reads the lines from `from` on, following fenced code, the MDC blocks and the
 * HTML comments. The page looks for the end of a block before it reads the
 * comments inside, so the code and the blocks of these comments count.
 */
export function* walk(lines: string[], from: number): Generator<WalkedLine> {
  const open: OpenBlock[] = []
  // The open blocks, by their number of colons.
  const openByColons = new Map<number, number>()
  let fence: string | undefined
  // The column the lines of the fenced code are read from, and the line before which an indented fence has no end.
  let fenceColumn = 0
  let searched = 0
  // The indent of the block opened on the line before, whose head may start here.
  let opened: number | undefined
  // The indent of the block whose head is being read. A head left open runs to
  // the end of the document, as in remark-mdc.
  let head: number | undefined
  // The last line of the comment being read, and the number of blocks open around it.
  let comment: { end: number, multiline: boolean, depth: number } | undefined
  for (let index = from; index < lines.length; index++) {
    const text = lines[index]!.replace(/\r$/, '')
    // The line that closes a block around the comment ends the comment too.
    if (comment && (index > comment.end || open.length < comment.depth))
      comment = undefined
    if (head !== undefined || (opened !== undefined && isYamlHeadEdge(text, opened))) {
      if (head === undefined)
        head = opened
      else if (isYamlHeadEdge(text, head))
        head = undefined
      opened = undefined
      yield { index, text, code: false, nested: true, yaml: true, ...(comment && { comment: true }), open }
      continue
    }
    opened = undefined
    const column = open.at(-1)?.column ?? 0
    const content = fromColumn(text, fence ? fenceColumn : column)
    if (!comment && !fence && COMMENT_BLOCK_RE.test(content)) {
      const end = commentEnd(lines, index)
      comment = end === undefined ? undefined : { end, multiline: end > index, depth: open.length }
    }
    const hidden = comment?.depth === 0
    let fenceOpen = fence || hidden ? undefined : FENCE_RE.exec(content)?.[1]
    if (fenceOpen)
      fenceColumn = column
    const indented = fence || fenceOpen || hidden || index < searched ? undefined : indentedFence(lines, index)
    if (indented?.closed) {
      fenceOpen = indented.ticks
      fenceColumn = indented.column
    }
    else if (indented) {
      searched = indented.end
    }
    const close = fence || fenceOpen ? undefined : BLOCK_CLOSE_RE.exec(text)
    const name = fence || fenceOpen || close || hidden ? undefined : BLOCK_OPEN_RE.exec(text)
    const code = Boolean(fence || fenceOpen)
    const nested = code || Boolean(name) || open.length > 0 || Boolean(comment?.multiline)
    let edge: WalkedLine['fence']
    if (fence && isFenceClose(content, fence)) {
      fence = undefined
      edge = 'close'
    }
    else if (fenceOpen) {
      fence = fenceOpen
      edge = 'open'
    }
    else if (close && open.length) {
      const colons = close[1]!.length
      // The count spares a search among thousands of open blocks for a line that closes none.
      while (openByColons.get(colons)) {
        const { length } = open.pop()!.colons
        openByColons.set(length, openByColons.get(length)! - 1)
        if (length === colons)
          break
      }
    }
    else if (name) {
      open.push({ name: name[3]!, colons: name[2]!, line: index + 1, column: name[1]!.length, length: name[2]!.length + name[3]!.length })
      opened = name[1]!.length
      openByColons.set(name[2]!.length, (openByColons.get(name[2]!.length) ?? 0) + 1)
    }
    yield { index, text, code, ...(edge && { fence: edge }), nested, ...(comment && { comment: true }), open }
  }
}

/** Classifies each line after the frontmatter; fenced code and MDC blocks are `nested`. */
export function scan(lines: string[], from: number): ScannedLine[] {
  const scanned: ScannedLine[] = []
  let paragraph: number | undefined

  for (const { index, text, nested } of walk(lines, from)) {
    const push = (kind: Kind, extra?: Partial<ScannedLine>) => scanned.push({ index, kind, text, ...extra })

    if (nested) {
      paragraph = undefined
      push('nested')
      continue
    }

    if (!text.trim()) {
      paragraph = undefined
      push('blank')
      continue
    }
    if (paragraph !== undefined && (SETEXT_H1_RE.test(text) || SETEXT_H2_RE.test(text))) {
      push(SETEXT_H1_RE.test(text) ? 'h1' : 'h2', { from: paragraph })
      paragraph = undefined
      continue
    }
    const atx = ATX_RE.exec(text)
    if (atx) {
      const level = atx[1]!.length
      push(level === 1 ? 'h1' : level === 2 ? 'h2' : level === 3 ? 'h3' : 'text')
      paragraph = undefined
      continue
    }
    if (THEMATIC_BREAK_RE.test(text)) {
      push('break')
      paragraph = undefined
      continue
    }
    if (OTHER_BLOCK_RE.test(text))
      paragraph = undefined
    else if (paragraph === undefined)
      paragraph = index
    push('text')
  }
  return scanned
}

/**
 * The inline code of a line, its backticks included, and their number. As in
 * Markdown, a run of backticks opens code that the next run of the same length
 * closes.
 */
export function inlineCode(text: string): Array<{ from: number, to: number, ticks: number }> {
  const runs = [...text.matchAll(/`+/g)].map(run => ({ from: run.index, to: run.index + run[0].length, length: run[0].length }))
  const nextRun = new Map<number, number>()
  const closing = runs.map(() => -1)
  for (let index = runs.length - 1; index >= 0; index--) {
    closing[index] = nextRun.get(runs[index]!.length) ?? -1
    nextRun.set(runs[index]!.length, index)
  }
  const code: Array<{ from: number, to: number, ticks: number }> = []
  for (let index = 0; index < runs.length; index++) {
    if (closing[index] === -1)
      continue
    const { from, length } = runs[index]!
    index = closing[index]!
    code.push({ from, to: runs[index]!.to, ticks: length })
  }
  return code
}

/** The line with its inline code blanked, so the columns stay those of the source. */
function withoutInlineCode(text: string): string {
  const parts: string[] = []
  let read = 0
  for (const { from, to } of inlineCode(text)) {
    parts.push(text.slice(read, from), ' '.repeat(to - from))
    read = to
  }
  return parts.length ? parts.join('') + text.slice(read) : text
}

/**
 * The lines of a deck outside the frontmatter, fenced code and the YAML heads of the blocks, with inline code
 * blanked so the columns stay those of the source.
 */
export function* proseLines(raw: string): Generator<{ line: number, prose: string }> {
  for (const { index, text, code, yaml } of walk(raw.split('\n'), frontmatterLineCount(raw))) {
    if (!code && !yaml)
      yield { line: index + 1, prose: withoutInlineCode(text) }
  }
}

/** What HTML comments hide on a line of a deck: 1-based line and 0-based columns, the end excluded. */
export interface CommentRange {
  line: number
  from: number
  to: number
}

/**
 * The HTML comments that Markdown hides, outside the frontmatter, code and the
 * YAML heads of the blocks: the whole lines of a comment that starts its line,
 * and a comment that follows text, read on its line alone. A heading, a list or
 * a block on the next line would show the rest of it. With `html`, a comment that
 * starts its line hides nothing after its `-->`: the page shows the HTML written there.
 */
export function commentRanges(raw: string, { html = false } = {}): CommentRange[] {
  const ranges: CommentRange[] = []
  for (const { index, text, code, yaml, comment } of walk(raw.split('\n'), frontmatterLineCount(raw))) {
    const line = index + 1
    const opening = text.indexOf('<!--')
    const whole = comment && (!html || code || yaml || opening === -1 || !text.includes('-->', opening + COMMENT_OPEN_LENGTH))
    if (whole)
      ranges.push({ line, from: 0, to: text.length })
    if (code || yaml || whole)
      continue
    const prose = comment ? text : withoutInlineCode(text)
    for (let from = prose.indexOf('<!--'); from !== -1; from = prose.indexOf('<!--', from + 1)) {
      if (prose[from - 1] === '\\')
        continue
      const close = prose.indexOf('-->', from + COMMENT_OPEN_LENGTH)
      if (close === -1)
        break
      ranges.push({ line, from, to: close + 3 })
      from = close
    }
  }
  return ranges
}

/** The items written outside the comments of `commentRanges`, in the order of the text. */
export function outsideComments<Item extends { line: number, column: number }>(raw: string, items: readonly Item[], options?: { html?: boolean }): Item[] {
  const comments = commentRanges(raw, options)
  let next = 0
  return [...items].sort((a, b) => a.line - b.line || a.column - b.column).filter(({ line, column }) => {
    while (next < comments.length && (comments[next]!.line < line || (comments[next]!.line === line && comments[next]!.to <= column)))
      next++
    const comment = comments[next]
    return !comment || comment.line > line || comment.from > column
  })
}

// A quoted value keeps its backslash escapes, as `\'` in `'"x\'y"'`. An
// attribute written alone has no value.
const ATTRIBUTE_RE = /(^|\s)([:@]?[\w:.-]+)(?:=(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\s"']+)))?/g

export interface WrittenAttribute {
  name: string
  /** Undefined for an attribute written alone. */
  value?: string
  /** 0-based column in the line, and length of the attribute's text. */
  column: number
  length: number
  /** 1-based line of an attribute of the YAML head; one of the `{…}` block is on the line of its directive. */
  line?: number
}

/** The attributes of the `{…}` block whose content starts at `offset` in its line. */
export function* blockAttributes(content: string, offset: number): Generator<WrittenAttribute> {
  for (const attribute of content.matchAll(ATTRIBUTE_RE)) {
    const [text, space, name, ...values] = attribute
    yield {
      name: name!,
      // MDC decodes `&quot;`, which `attributeSource` writes in a value holding both quotes.
      value: values.find(value => value !== undefined)?.replace(/\\(.)/g, '$1').replaceAll('&quot;', '"'),
      column: offset + attribute.index + space!.length,
      length: text.length - space!.length,
    }
  }
}

/**
 * The lines of a deck that hold a link reference definition (`[label]: address`),
 * outside fenced code, from the first line of the text: the 1-based line and
 * the text as written.
 */
export function linkDefinitionLines(raw: string): Array<{ line: number, text: string }> {
  const lines = raw.split('\n')
  const found: Array<{ line: number, text: string }> = []
  for (const { index, code } of walk(lines, 0)) {
    if (!code && LINK_DEFINITION_RE.test(lines[index]!))
      found.push({ line: index + 1, text: lines[index]! })
  }
  return found
}
