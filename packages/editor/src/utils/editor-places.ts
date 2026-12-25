import type { EditorState, Text } from '@codemirror/state'
import type { SyntaxNode } from '@lezer/common'
import type { ParserId } from '@vignettes/core/deck'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { ANNOTATION_TAGS, ATX_RE, BLOCK_CLOSE_RE, BLOCK_OPEN_RE, blockEndAround, blocksAround, FENCE_RE, frontmatterLineCount, isTableDelimiter, LIST_MARKER, parserIdFor, slideOpenings, slideRanges, slideTitle, splitFrontmatter, THEMATIC_BREAK_RE } from '@vignettes/core/deck'
import { slideAtLine } from '@vignettes/nuxt/slide-map'
import { indentOf } from './editor-frontmatter'
import { firstFilledLine, firstSlide, isAboveSlides, lastFilledLine, slideContentAt } from './editor-slides'

/**
 * Where a command writes in the deck: a block, an annotation or a new slide goes
 * in the slide of the caret, never in the frontmatter, apart from the text
 * around it, and leaves whole what it would break.
 */

interface Span {
  from: number
  to: number
}

/** The text that an insertion replaces, and what it writes before and after its own text. */
export interface InsertionPlace extends Span {
  lead: string
  tail: string
}

/** Whether the line under `pos` holds text, which a blank line sets apart from what is written at `pos`. */
export function touchesBelow(doc: Text, pos: number): boolean {
  const { number } = doc.lineAt(pos)
  return number < doc.lines && Boolean(doc.line(number + 1).text.trim())
}

/** What `span` covers of the slides: above them, the place of the caret that shows the first one. */
export function slideSpan(state: EditorState, { from, to }: Span): Span {
  const first = firstSlide(state)
  if (first && isAboveSlides(state, to))
    return { from: first.contentFrom, to: first.contentFrom }
  const frontmatterEnd = frontmatterLineCount(state.doc.toString())
  const start = frontmatterEnd ? Math.max(from, state.doc.line(frontmatterEnd).to) : from
  return { from: start, to: Math.max(start, to) }
}

const LIST_ITEM_RE = new RegExp(`^\\s*${LIST_MARKER}\\s`)
const NOT_PARAGRAPH_RES = [ATX_RE, THEMATIC_BREAK_RE, FENCE_RE, BLOCK_OPEN_RE, BLOCK_CLOSE_RE]

/** Whether the 1-based `line` goes on with the paragraph of the line above it. */
function continuesParagraph(doc: Text, line: number): boolean {
  return line > 1 && [doc.line(line - 1).text, doc.line(line).text]
    .every(text => text.trim() && !NOT_PARAGRAPH_RES.some(re => re.test(text)))
}

/**
 * The end of the outermost list item around the 1-based `line`, in a block at
 * `column`, when the item goes on below that line: a block there would cut it,
 * and the rest of the item would read as code or as another list.
 */
function itemEndBelow(doc: Text, line: number, column: number): number | undefined {
  let item: number | undefined
  let indent = Infinity
  for (let n = line; n > 0 && indent > column; n--) {
    const { text } = doc.line(n)
    if (!text.trim() || indentOf(text) >= indent)
      continue
    if (LIST_ITEM_RE.test(text))
      item = indent = indentOf(text)
    else if (!continuesParagraph(doc, n))
      indent = indentOf(text)
  }
  if (item === undefined)
    return undefined
  let end: number | undefined
  for (let n = line + 1; n <= doc.lines; n++) {
    const { text, to } = doc.line(n)
    if (text.trim() && indentOf(text) <= item)
      break
    if (text.trim())
      end = to
  }
  return end
}

export const ANNOTATION_RE = new RegExp(`^\\s*:(?:${ANNOTATION_TAGS.join('|')})\\b`)
// Attributes, with the component, the link or the image right before them, an
// address written alone, which the slides turn into a link, and a text that they
// strike for a single `~` on each side.
const WHOLE_RE = /(?<![^\s{}])[^\s{}]*\{[^{}]*\}|(?<!\S)\S*(?::\/\/|www\.|@)\S*|(?<!~)~(?!\s)[^~]+(?<!\s)~(?!~)/g

// What a block may cut where the caret is: the text of a paragraph or of a list.
const CUTTABLE_NODES = new Set(['Deck', 'Body', 'Document', 'Paragraph', 'BulletList', 'OrderedList', 'ListItem'])

/** Whether a block may cut `node`. A table reads as a paragraph. */
function isCuttable(doc: Text, { name, from, to }: SyntaxNode): boolean {
  return CUTTABLE_NODES.has(name) && !(name === 'Paragraph' && doc.sliceString(from, to).split('\n').some(isTableDelimiter))
}

// The milliseconds that reading a long deck down to the caret may take.
const PARSE_BUDGET = 200

/**
 * The outermost node, in the slide that ends at `slideEnd`, that a block over
 * `span` would cut. A component opens with its line and the YAML head below it.
 * A block before a heading would go to the slide before, in a deck that its
 * headings cut: it cuts that heading.
 */
function cutNode(state: EditorState, { from, to }: Span, slideEnd: number): SyntaxNode | undefined {
  const tree = ensureSyntaxTree(state, to, PARSE_BUDGET) ?? syntaxTree(state)
  let cut: SyntaxNode | undefined
  for (const side of [-1, 1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(from, side); node; node = node.parent) {
      const start = node.name === 'MdcYamlHead' ? node.prevSibling!.from : node.from
      const end = node.nextSibling?.name === 'MdcYamlHead' ? node.nextSibling.to : node.to
      const holds = from === to
        ? to < end && (start < from || node.name.includes('Heading'))
        : start <= from && to <= end && to - from < end - start
      if (holds && end <= slideEnd && end >= (cut?.to ?? 0) && !isCuttable(state.doc, node))
        cut = node
    }
  }
  return cut
}

/**
 * The end of what a block over `span` would break, under which it goes: a
 * heading, an annotation, a link, an address, a table, a quote, code, or a
 * component when the caret is in its opening or in its code.
 */
function brokenEnd(state: EditorState, span: Span, slideEnd: number): number | undefined {
  const { doc } = state
  const line = doc.lineAt(span.from)
  const node = cutNode(state, span, slideEnd)
  if (node) {
    const component = /^(?:Mdc|FencedCode)/.test(node.name) ? blockEndAround(doc.toString(), line.number) : undefined
    return component ? doc.line(component).to : doc.lineAt(node.to).to
  }
  if (span.to > line.to)
    return undefined
  const isWithin = ({ from, to }: Span) => span.from === span.to ? from < span.from && span.to < to : from <= span.from && span.to <= to && to - from > span.to - span.from
  const annotation = ANNOTATION_RE.test(line.text) && isWithin(line)
  const whole = [...line.text.matchAll(WHOLE_RE)]
    .some(({ index, 0: { length } }) => isWithin({ from: line.from + index, to: line.from + index + length }))
  return annotation || whole ? line.to : undefined
}

/**
 * What a block over `span` replaces, in the slide that the preview shows for the
 * caret: `span`, or the end of what the block would break. The `---` that opens
 * a slide shows the slide before it, or the slide it opens when that slide is
 * still empty, or in a deck that its headings cut.
 */
function blockSpan(state: EditorState, span: Span): Span {
  const { doc } = state
  const { number, to } = doc.lineAt(span.from)
  const text = doc.toString()
  const slides = slideOpenings(text, parserIdFor(splitFrontmatter(text).data))
  const opened = slides.find(({ separatorLine }) => separatorLine === number)
  const next = slides.find(({ separatorLine = 0 }) => separatorLine > number)?.separatorLine
  const at = opened && span.to <= to
    ? opened.startLine > number ? doc.line(lastFilledLine(state, 1, number - 1)).to : to
    : brokenEnd(state, span, next ? doc.line(next - 1).to : doc.length)
  return at === undefined ? span : { from: at, to: at }
}

/**
 * Where a block goes over `span` so that it stands apart from the text around
 * it: after a blank line, at the column of the block that holds it, and after
 * the end of the list item around it, or of what it would break. `indent` goes
 * at the start of each of its lines.
 * MDC reads a block written right under a list item or a quote, or indented
 * like the text of an item, into that item.
 */
export function blockPlace(state: EditorState, span: Span): InsertionPlace & { indent: string } {
  const { doc } = state
  const { from, to } = blockSpan(state, slideSpan(state, span))
  const line = doc.lineAt(from)
  const before = doc.sliceString(line.from, from).trim()
  const after = doc.sliceString(to, doc.lineAt(to).to).trim()
  // With the caret before its text, a line goes whole under the block.
  const whole = from === to && !before && Boolean(after)
  const above = whole ? line.number - 1 : line.number
  const column = blocksAround(doc.toString(), above + 1).at(-1)?.column ?? 0
  const indent = ' '.repeat(column)
  const itemEnd = itemEndBelow(doc, above, column)
  if (itemEnd !== undefined)
    return { from: itemEnd, to: itemEnd, lead: `\n\n${indent}`, tail: '', indent }
  const lineAbove = line.number > 1 ? doc.line(line.number - 1).text : ''
  const underText = lineAbove.trim() && !BLOCK_OPEN_RE.test(lineAbove) && !BLOCK_CLOSE_RE.test(lineAbove)
  return {
    from: before ? from : line.from,
    to: whole ? line.from : to,
    lead: `${before ? '\n\n' : underText ? '\n' : ''}${indent}`,
    tail: after ? `\n\n${whole ? '' : indent}` : '',
    indent,
  }
}

/**
 * Where an annotation of the slide under the caret goes: on its own line, under
 * the title of the slide, or before its first text without one, and at the caret
 * in a slide still empty.
 */
export function annotationPlace(state: EditorState): InsertionPlace {
  const { doc, selection: { main: { head } } } = state
  const caret = slideSpan(state, { from: head, to: head })
  const slide = slideContentAt(state, doc.lineAt(caret.from).number)
  if (!slide?.text.trim()) {
    const place = blockPlace(state, caret)
    // A `---` right under a line of text makes a heading of it.
    return { ...place, tail: touchesBelow(doc, place.to) ? '\n' : '' }
  }
  const { from } = doc.line(slide.from)
  const title = slideTitle(slide.text)
  const line = title
    ? doc.line(doc.lineAt(from + title.to).number + Number(title.underlined))
    : doc.line(firstFilledLine(state, slide.from, slide.to))
  // An empty heading opens the slide too, in a deck that its headings cut.
  return title || ATX_RE.test(line.text)
    ? { from: line.to, to: line.to, lead: '\n\n', tail: touchesBelow(doc, line.to) ? '\n' : '' }
    : { from: line.from, to: line.from, lead: '', tail: '\n\n' }
}

/**
 * The parser of the deck, and where a new slide goes: after the text of the
 * slide that the preview shows for the caret and of the vertical slides placed
 * under it, which stay whole. `tail` keeps it a blank line away from the next
 * slide: a `---` right under a text makes a heading of it.
 */
export function slideInsertPlace(state: EditorState): { parser: ParserId, pos: number, tail: string } {
  const { doc } = state
  const text = doc.toString()
  const parser = parserIdFor(splitFrontmatter(text).data)
  const ranges = slideRanges(text, parser)
  const { h } = slideAtLine(ranges, doc.lineAt(state.selection.main.head).number)
  const next = ranges.find(range => range.h > h)
  const end = next ? (next.separatorLine ?? next.startLine) - 1 : doc.lines
  const lastLine = Math.max(lastFilledLine(state, 1, end), frontmatterLineCount(text))
  const pos = doc.line(lastLine).to
  return { parser, pos, tail: touchesBelow(doc, pos) ? '\n' : '' }
}
