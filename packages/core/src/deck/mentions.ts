import type { ComponentAttribute } from './components.ts'
import type { TextPlace } from './images.ts'
import type { OpenBlock, WrittenAttribute } from './scan.ts'
import type { SlideRange } from './split.ts'
import type { YamlValueForm } from './yaml-attributes.ts'
import { acceptsMediaReference, isRefusedEmbed, isValueless, readAttribute } from './attributes.ts'
import { ANNOTATION_TAGS, attributeNamed, componentKey, DECK_ANNOTATIONS, deckComponentNamed, deckComponents } from './components.ts'
import { parseMediaReference } from './extensions.ts'
import { frontmatterLineCount } from './frontmatter.ts'
import { HTML_TAGS } from './html-tags.ts'
import { LAYOUT_ATTRIBUTES, legacyComponentLayout } from './layout.ts'
import { isRefusedElement } from './refused-markup.ts'
import { ATX_RE, BLOCK_CLOSE_RE, BLOCK_OPEN_RE, blockAttributes, FENCE_RE, fromColumn, LIST_MARKER, OTHER_BLOCK_RE, proseLines, THEMATIC_BREAK_RE, walk } from './scan.ts'
import { slideIndexAt } from './split.ts'
import { yamlHeads } from './yaml-attributes.ts'

/**
 * The places where a deck writes its blocks, directives, attributes and values,
 * read from its markdown text for the editor and the deck check, the blocks
 * around a line and the fragment under it, and the declaration of a directive.
 */

/** A component name as written in the source: `::Name`, `:::Name`, `:name{…}`. */
export interface ComponentMention {
  name: string
  /** 1-based line in the whole document. */
  line: number
  /** 0-based column of the first colon. */
  column: number
  /** Length of the colons and the name. */
  length: number
}

const DIRECTIVE_RE = /(^|[\s([])(:+)([a-z][\w-]*)/gi
// A label followed by `{{` stands before a binding.
const DIRECTIVE_ATTRIBUTES_RE = /(^|[\s([])(:+)([a-z][\w-]*)(\[[^[\]]*\](?!\{\{))?\{/gi
const ATTRIBUTE_BLOCK_RE = /\{([^{}]*)\}/g

/**
 * The blocks that no closing line ends before the end of the text, which MDC
 * closes at the end of the text, so they take in the slides that follow them.
 */
export function unclosedBlocks(raw: string): OpenBlock[] {
  let open: readonly OpenBlock[] = []
  for (const line of walk(raw.split('\n'), frontmatterLineCount(raw)))
    open = line.open
  return [...open]
}

// An html comment ends the paragraph of an item, as any html block that interrupts a paragraph.
const HTML_COMMENT_RE = /^ {0,3}<!--/
// A list marker or a quote mark, with the spaces before its text: past four, they belong to the code of the item.
const MARKER_RE = new RegExp(`^ {0,3}(?:${LIST_MARKER}(?:[ \\t]{1,4}(?=\\S)|[ \\t])|>[ \\t]?)`)

/** The text of a line after its list markers and its quote marks. */
function markedText(content: string): { text: string, marked: boolean, quoted: boolean } {
  let text = content
  let quoted = false
  for (let marker = MARKER_RE.exec(text); marker; marker = MARKER_RE.exec(text)) {
    quoted ||= marker[0].includes('>')
    text = text.slice(marker[0].length)
  }
  return { text, marked: text.length < content.length, quoted }
}

/** A text of an item or a quote that opens a paragraph, which the next line continues. */
const opensParagraph = (text: string) => Boolean(text.trim()) && !/^ {4}|^\t/.test(text) && !OTHER_BLOCK_RE.test(text) && !THEMATIC_BREAK_RE.test(text) && !FENCE_RE.test(text)

/**
 * The blocks whose opening line follows the paragraph of a list item or a quote
 * without a blank line, less indented than the text of the item: MDC reads
 * them into that item, at the end of its last line. The development build of
 * micromark, which the studio of `mise run dev` loads, stops on them instead.
 */
export function blocksInItems(raw: string): OpenBlock[] {
  const found: OpenBlock[] = []
  // The column of the text of the last item, or `Infinity` in a quote, whose
  // paragraph takes any line that does not start with `>`.
  let item: number | undefined
  let paragraph = false
  let quotedCode = false
  for (const { index, text, code, yaml, open } of walk(raw.split('\n'), frontmatterLineCount(raw))) {
    const opened = open.at(-1)
    if (code || yaml) {
      paragraph = false
      continue
    }
    if (paragraph && item !== undefined && opened?.line === index + 1 && opened.column < item)
      found.push(opened)
    if (BLOCK_OPEN_RE.test(text) || BLOCK_CLOSE_RE.test(text)) {
      item = undefined
      paragraph = false
      continue
    }
    const content = fromColumn(text, opened?.column ?? 0)
    const inside = fromColumn(content, item !== undefined && item < Infinity ? item : 0)
    const line = markedText(inside)
    const fence = line.quoted && FENCE_RE.test(line.text)
    quotedCode = line.quoted && quotedCode !== fence
    if (line.marked) {
      item = line.quoted ? Infinity : content.length - line.text.length
      paragraph = !quotedCode && opensParagraph(line.text)
      continue
    }
    const indented = content.length - inside.length === item
    paragraph = paragraph
      ? Boolean(text.trim()) && !HTML_COMMENT_RE.test(inside) && !ATX_RE.test(inside) && !THEMATIC_BREAK_RE.test(inside)
      : indented && opensParagraph(inside)
    // A line at the margin that continues no paragraph is out of the item.
    if (!paragraph && !indented && text.trim())
      item = undefined
  }
  return found
}

/** The 1-based line that closes the outermost block open at the 1-based `line`: none outside a block, or when no line closes it. */
export function blockEndAround(raw: string, line: number): number | undefined {
  let outer: OpenBlock | undefined
  for (const { index, open } of walk(raw.split('\n'), frontmatterLineCount(raw))) {
    if (index + 1 === line && open.length)
      outer = open[0]
    if (outer && index + 1 > line && !open.includes(outer))
      return index + 1
  }
  return undefined
}

/** The 0-based indexes of the lines of a markdown text that belong to fenced code, its fences included. */
export function codeLines(markdown: string): Set<number> {
  const code = new Set<number>()
  for (const { index, code: fenced } of walk(markdown.split('\n'), 0)) {
    if (fenced)
      code.add(index)
  }
  return code
}

/** The blocks open around the 1-based `line`, outermost first: those the lines above it opened and did not close. */
export function blocksAround(raw: string, line: number): OpenBlock[] {
  let around: OpenBlock[] = []
  for (const walked of walk(raw.split('\n'), frontmatterLineCount(raw))) {
    if (walked.index + 1 >= line)
      break
    around = [...walked.open]
  }
  return around
}

/** The component whose items and blocks are fragments. */
const FRAGMENTS_BLOCK = 'Fragments'
const LIST_ITEM_RE = new RegExp(`^\\s*${LIST_MARKER}[ \\t]+`)

interface FragmentCounter {
  /** The name the contract gives the component, or the written name of an unregistered one. */
  name: string
  fragments: boolean
  /** Fragments counted so far, the writing-order index of the next one. */
  count: number
  /** Diagram node ids to their fragment index, for the edges. */
  nodes: Map<string, number>
  /** The column where the text of the last list item starts, while a line indented to it continues that item. */
  itemContent?: number
}

/**
 * The Reveal fragment index under the 1-based `line`, -1 before the first
 * fragment of its slide, so an editor can open the preview at that step.
 * Counted in writing order, or by their `step`: the children the contract
 * declares as fragments of their parent (`DeckComponent.fragment`), and each
 * item or block of a `::Fragments` block, a fenced code block counting as one.
 * A container with `:fragments="false"` counts nothing.
 */
export function fragmentAtLine(raw: string, ranges: SlideRange[], line: number): number {
  const start = ranges[Math.max(slideIndexAt(ranges, line), 0)]?.startLine ?? 1
  const containers = new Set([FRAGMENTS_BLOCK, ...deckComponents().filter(component => component.fragment).map(component => component.parent)])
  const counters = new Map<OpenBlock, FragmentCounter>()
  let index = -1
  // The line above ends a block: a blank line, a line that opens a block or a closing fence.
  let afterBreak = true
  for (const { index: at, text, code, fence, open } of walk(raw.split('\n'), start - 1)) {
    if (at + 1 > line)
      break
    const block = open.at(-1)
    const opens = block?.line === at + 1
    if (block && opens) {
      const component = deckComponentNamed(block.name)
      const name = component?.name ?? block.name
      const attributes = new Map(attributeBlockAt(text, block.column + block.length).written.map(({ name, value }) => [name, value]))
      const outer = open.at(-2)
      const parent = outer && counters.get(outer)
      if (parent?.fragments && component?.fragment && component.parent === parent.name) {
        if (component.fragment === 'link') {
          const ends = [attributes.get('from'), attributes.get('to')]
            .map(id => (id === undefined ? undefined : parent.nodes.get(id)))
            .filter((value): value is number => value !== undefined)
          index = ends.length ? Math.max(...ends) : Math.max(parent.count - 1, 0)
        }
        else {
          const written = attributes.get('step') ?? attributes.get(':step')
          const own = written !== undefined && !Number.isNaN(Number(written)) ? Number(written) : parent.count
          parent.count++
          const id = attributes.get('id')
          if (id)
            parent.nodes.set(id, own)
          index = own
        }
      }
      counters.set(block, { name, fragments: containers.has(name) && attributes.get(':fragments') !== 'false', count: 0, nodes: new Map() })
    }
    else {
      const top = block && counters.get(block)
      // The lines of fenced code belong to the block that its opening fence starts.
      if (top?.name === FRAGMENTS_BLOCK && top.fragments && text.trim() && (!code || fence === 'open')) {
        const item = LIST_ITEM_RE.exec(text)
        // After a blank line, a line indented to the text of the list item above continues that item.
        const continues = !item && top.itemContent !== undefined && text.length - text.trimStart().length >= top.itemContent
        // A fence at the first column starts a block, after a paragraph or a list too.
        if (item || (afterBreak && !continues) || (fence === 'open' && !/^\s/.test(text)))
          index = top.count++
        if (item)
          top.itemContent = item[0].length
        else if (afterBreak && !continues)
          top.itemContent = undefined
      }
    }
    afterBreak = !text.trim() || opens || fence === 'close'
  }
  return index
}

/** A directive as written in the source, with its colons: `::Quote`, `:::Columns`, `:pretitle`. */
export interface DirectiveMention extends ComponentMention {
  colons: string
  /** 0-based columns of its `{…}` block when it has one, the closing brace included; to the end of the line when the block stays open. */
  attributes?: { from: number, to: number }
}

/**
 * What is wrong in a value: its closing quote is missing, a quote cuts it, no
 * space separates it from the next attribute, which all stop MDC; or
 * typographic quotes surround it, which MDC reads as text.
 */
type ValueFault = 'quote' | 'inner-quote' | 'space' | 'typographic'

const VALUE_START_RE = /[={}"']/g
const UNQUOTED_VALUE_RE = /[^\s}]*/y
// What follows a value whose next attribute has no space before it: `role="…"`, `.class`.
const NEXT_ATTRIBUTE_RE = /[:\w][\w:.-]*\s*=\s*["']|[.#][a-z]/iy
const TYPOGRAPHIC_QUOTE_RE = /[«»“”„]/

/** Whether the attribute whose `=` is at `equals` is bound: its name, read back to a space or to `from`, starts with a colon. */
function isBoundAt(text: string, from: number, equals: number): boolean {
  let start = equals
  while (start > from && /\s/.test(text[start - 1]!))
    start--
  while (start > from && !/\s/.test(text[start - 1]!))
    start--
  return text[start] === ':'
}

/**
 * The end of the value that `quote` opens at `from`, as MDC reads it: the next
 * quote of its kind. In a bound attribute, a backslash after the first
 * character escapes the next one.
 */
function quotedValueEnd(text: string, from: number, bound: boolean): number | undefined {
  const quote = text[from]!
  let end = from + 1
  if (text[end] !== quote)
    end++
  while (end < text.length && text[end] !== quote)
    end += bound && text[end] === '\\' ? 2 : 1
  return end < text.length ? end : undefined
}

/** The attributes read from a column: their closing brace, none when MDC stops before it, and the fault of a value. */
interface ValuesReading {
  close?: number
  fault?: ValueFault
}

/** A value without quotes: its bounds, and the columns of its last straight and typographic quotes, -1 when it holds none. */
interface UnquotedValue {
  from: number
  to: number
  quote: number
  typographic: number
}

/**
 * Reads the values without quotes of a line. A value may hold the opening of
 * thousands of blocks, whose own values end with it: they take its reading.
 */
function unquotedReader(text: string): (from: number) => UnquotedValue {
  let last: UnquotedValue | undefined
  return (from) => {
    if (!last || from < last.from || from >= last.to) {
      UNQUOTED_VALUE_RE.lastIndex = from
      const [value] = UNQUOTED_VALUE_RE.exec(text)!
      const lastOf = (quotes: string) => Math.max(...[...quotes].map(quote => value.lastIndexOf(quote)))
      const [quote, typographic] = [lastOf('"\''), lastOf('«»“”„')].map(column => column < 0 ? -1 : from + column)
      last = { from, to: from + value.length, quote: quote!, typographic: typographic! }
    }
    return last
  }
}

/** Reads the attributes from the column `index`, outside a value, to the end of the next value, or to where MDC stops. */
function readNextValue(text: string, index: number, readUnquoted: (from: number) => UnquotedValue): { next: number, typographic: boolean } | ValuesReading {
  VALUE_START_RE.lastIndex = index
  const start = VALUE_START_RE.exec(text)
  if (!start)
    return {}
  const typographic = TYPOGRAPHIC_QUOTE_RE.test(text.slice(index, start.index))
  if (start[0] === '}')
    return { close: start.index, fault: typographic ? 'typographic' : undefined }
  if (start[0] === '{')
    return { fault: typographic ? 'typographic' : undefined }
  if (start[0] !== '=')
    return { fault: typographic ? 'typographic' : 'inner-quote' }
  let value = start.index + 1
  while (text[value] === ' ' || text[value] === '\t')
    value++
  if (text[value] !== '"' && text[value] !== '\'') {
    const unquoted = readUnquoted(value)
    const surrounded = typographic || unquoted.typographic >= value
    return unquoted.quote >= value
      ? { fault: surrounded ? 'typographic' : 'inner-quote' }
      : { next: unquoted.to, typographic: surrounded }
  }
  const end = quotedValueEnd(text, value, isBoundAt(text, index, start.index))
  if (end === undefined)
    return { fault: 'quote' }
  const next = end + 1
  if (next === text.length || /[\s}]/.test(text[next]!))
    return { next, typographic }
  NEXT_ATTRIBUTE_RE.lastIndex = next
  return { fault: NEXT_ATTRIBUTE_RE.test(text) ? 'space' : 'inner-quote' }
}

/**
 * Reads the attributes opened at a column of a line as MDC reads them. The
 * readings of two columns that reach the end of the same value go on as one: a
 * line may open thousands of blocks inside the values of one another.
 */
function valuesReader(text: string): (open: number) => ValuesReading {
  const readings = new Map<number, ValuesReading>()
  const readUnquoted = unquotedReader(text)
  return (open) => {
    const passed: { index: number, typographic: boolean }[] = []
    let index = open
    let reading = readings.get(index)
    while (!reading) {
      const read = readNextValue(text, index, readUnquoted)
      if ('next' in read) {
        passed.push({ index, typographic: read.typographic })
        index = read.next
        reading = readings.get(index)
      }
      else {
        reading = read
        readings.set(index, read)
      }
    }
    for (const { index, typographic } of passed.reverse()) {
      if (typographic && !reading.fault)
        reading = { ...reading, fault: 'typographic' }
      readings.set(index, reading)
    }
    return reading
  }
}

/** What closes the attributes opened at a column of a line, and where their text stops. */
interface AttributesEnd {
  /** The closing brace, outside the quoted values; else what is missing. */
  close: number | 'brace' | 'quote'
  /** What is wrong in a value of the line. */
  fault?: ValueFault
  /** The closing brace, the next directive that opens a block outside the quoted values, or the end of the line. */
  stop: number
}

/**
 * The end of the attributes opened at each column of a line. Those that MDC
 * cannot read end where one pass from the end of the line, made at the first of
 * them, finds their brace: a line may open thousands of blocks.
 */
function attributesEnds(prose: string): (open: number) => AttributesEnd {
  const size = prose.length + 2
  let tables: { close: Int32Array, stop: Int32Array } | undefined
  const read = () => {
    const directives = new Set([...prose.matchAll(DIRECTIVE_ATTRIBUTES_RE)].map(match => match.index + match[1]!.length))
    // -1 stands for a missing brace, -2 for a missing quote.
    const outside = { close: new Int32Array(size).fill(-1), stop: new Int32Array(size).fill(prose.length) }
    const quoted = { close: new Int32Array(size).fill(-2), stop: new Int32Array(size).fill(prose.length) }
    for (let index = prose.length - 1; index >= 0; index--) {
      const char = prose[index]
      const next = char === '\\' ? index + 2 : index + 1
      const [fromOutside, fromQuoted] = char === '"' ? [quoted, outside] : [outside, quoted]
      outside.close[index] = char === '}' ? index : fromOutside.close[next]!
      outside.stop[index] = char === '}' || directives.has(index) ? index : fromOutside.stop[next]!
      quoted.close[index] = fromQuoted.close[next]!
      quoted.stop[index] = fromQuoted.stop[next]!
    }
    return outside
  }
  const readValues = valuesReader(prose)
  return (open) => {
    const { close: end, fault } = readValues(open)
    if (end !== undefined)
      return { close: end, stop: end, fault }
    tables ??= read()
    const close = tables.close[open]!
    return { close: close === -1 ? 'brace' : close === -2 ? 'quote' : close, stop: tables.stop[open]!, fault }
  }
}

/**
 * The `{…}` block written at the 0-based column `from` of a line, when one opens there: its columns,
 * the closing brace included, or to the end of the line when the block stays open; its attributes;
 * and whether MDC cannot read them. Its attributes stop at the next directive
 * that opens a block outside the quoted values.
 */
function attributeBlockAt(text: string, from: number, ends = attributesEnds(text)): { attributes?: { from: number, to: number }, written: WrittenAttribute[], malformed: boolean } {
  if (text[from] !== '{')
    return { written: [], malformed: false }
  const { close, stop, fault } = ends(from + 1)
  return { attributes: { from, to: typeof close === 'number' ? close + 1 : text.length }, written: [...blockAttributes(text.slice(from + 1, stop), from + 1)], malformed: typeof close === 'string' || (fault !== undefined && fault !== 'typographic') }
}

/** The attribute without the colon that binds it: MDC gives `alt` and `:alt` to the same prop. */
const unbound = (name: string) => name.replace(/^:/, '')

/**
 * The attributes of the YAML head of each block, by the place of its opening
 * line (`line:column`), with the head's reading error when it has one.
 */
function yamlHeadsByBlock(raw: string): Map<string, ReturnType<typeof yamlHeads>[number]> {
  return new Map(yamlHeads(raw).map(head => [`${head.block.line}:${head.block.column}`, head]))
}

/**
 * The directives written in a deck with the attributes of their `{…}` block,
 * then those of their YAML head, outside the frontmatter, fenced code and inline
 * code. An attribute of the head and one of the `{…}` block that give the same
 * prop: the check reads the head, and the second comes in `overridden`. MDC
 * gives the head's value when both write the same name, and one of the two
 * when one of them binds it.
 */
export function* writtenDirectives(raw: string): Generator<{ mention: DirectiveMention, written: WrittenAttribute[], overridden: WrittenAttribute[], malformed: boolean }> {
  const heads = yamlHeadsByBlock(raw)
  for (const { line, prose } of proseLines(raw)) {
    const ends = attributesEnds(prose)
    for (const match of prose.matchAll(DIRECTIVE_RE)) {
      const [, before, colons, name] = match
      const column = match.index + before!.length
      const length = colons!.length + name!.length
      const { attributes, written, malformed } = attributeBlockAt(prose, column + length, ends)
      const head = heads.get(`${line}:${column}`)?.attributes ?? []
      const fromHead = new Set(head.map(attribute => unbound(attribute.name)))
      yield {
        mention: { name: name!, colons: colons!, line, column, length, ...(attributes && { attributes }) },
        written: [...written.filter(attribute => !fromHead.has(unbound(attribute.name))), ...head.map(({ name, value, line, column, length }) => ({ name, value, line, column, length }))],
        overridden: written.filter(attribute => fromHead.has(unbound(attribute.name))),
        malformed,
      }
    }
  }
}

/** The directives written in a deck, outside the frontmatter, fenced code and inline code. */
export function directiveMentions(raw: string): DirectiveMention[] {
  return [...writtenDirectives(raw)].map(({ mention }) => mention)
}

const ANNOTATION_KEYS = new Set(ANNOTATION_TAGS.map(componentKey))

/**
 * Whether the parser takes the annotation of `mention` out of the slide body:
 * it is written alone on `text`, a line outside the blocks, from its first
 * column. Indented, it may continue a list item, which keeps it.
 */
function isLiftedAnnotation(mention: DirectiveMention, text: string | undefined): boolean {
  const end = mention.attributes?.to ?? mention.column + mention.length
  return text !== undefined && mention.column === 0 && ANNOTATION_KEYS.has(componentKey(mention.name)) && !text.slice(end).trim()
}

/**
 * The places where the components named in `names` are written, outside the
 * frontmatter, fenced code and inline code. Names compare as `componentKey`
 * compares them. An annotation the parser takes out of the slide body is left
 * out.
 */
export function componentMentions(raw: string, names: Iterable<string>): ComponentMention[] {
  const wanted = new Set([...names].map(componentKey))
  const topLevel = topLevelLines(raw)
  return directiveMentions(raw)
    .filter(mention => wanted.has(componentKey(mention.name)) && !isLiftedAnnotation(mention, topLevel.get(mention.line)))
    .map(({ name, line, column, length }) => ({ name, line, column, length }))
}

// MDC names an element by the kebab case of the written name: `Strong` and `STRONG` give `strong`, `TBody` gives `t-body`.
const ONE_WORD_RE = /^(?:[a-z][a-z\d]*|[A-Z][a-z\d]*|[A-Z][A-Z\d]*)$/

/**
 * The names of the components a deck writes, once each, as `componentMentions`
 * places them: a directive written in a `{…}` block is an attribute or a value,
 * a directive named after an HTML element renders as that element, and the
 * parser lays its slide out with a component of the earlier format that
 * `legacyComponentLayout` reads.
 */
export function writtenComponentNames(raw: string): string[] {
  const topLevel = topLevelLines(raw)
  const names = outsideAttributeBlocks(raw, directiveMentions(raw))
    .filter(({ name }) => !(ONE_WORD_RE.test(name) && HTML_TAGS.has(name.toLowerCase())) && !legacyComponentLayout(name, {}))
    .filter(mention => !isLiftedAnnotation(mention, topLevel.get(mention.line)))
    .map(({ name }) => name)
  return [...new Set(names)]
}

/** The mentions written outside the `{…}` blocks, where a directive or a tag is an attribute or a value; those of a line come in their order. */
function outsideAttributeBlocks<Mention extends { line: number, column: number }>(raw: string, mentions: readonly Mention[]): Mention[] {
  const blocks = new Map<number, Array<{ from: number, to: number }>>()
  for (const { line, prose } of proseLines(raw))
    blocks.set(line, [...prose.matchAll(ATTRIBUTE_BLOCK_RE)].map(block => ({ from: block.index, to: block.index + block[0].length })))
  for (const { line, attributes } of directiveMentions(raw)) {
    if (attributes)
      blocks.get(line)?.push(attributes)
  }
  for (const line of blocks.values())
    line.sort((a, b) => b.from - a.from)
  // The mentions of a line come in their order: the blocks opened before one stay read for the next.
  const reached = new Map<number, number>()
  return mentions.filter(({ line, column }) => {
    const opened = blocks.get(line) ?? []
    let to = reached.get(line) ?? 0
    while (opened.length && opened.at(-1)!.from < column)
      to = Math.max(to, opened.pop()!.to)
    reached.set(line, to)
    return column >= to
  })
}

/** The lines of a deck outside the frontmatter, fenced code and MDC blocks, by their 1-based number. */
function topLevelLines(raw: string): Map<number, string> {
  const topLevel = new Map<number, string>()
  for (const { index, text, nested } of walk(raw.split('\n'), frontmatterLineCount(raw))) {
    if (!nested)
      topLevel.set(index + 1, text)
  }
  return topLevel
}

/** An annotation that the parser takes out of the slide body, with the attributes of its `{…}` block. */
export interface LiftedAnnotation {
  name: string
  /** 1-based line in the whole document. */
  line: number
  /** The written attributes, `true` for one written alone. */
  attributes: Record<string, string | true>
}

/** The annotations that the parser takes out of the slide body, in writing order (see `isLiftedAnnotation`). */
export function liftedAnnotations(raw: string): LiftedAnnotation[] {
  const topLevel = topLevelLines(raw)
  return [...writtenDirectives(raw)]
    .filter(({ mention }) => isLiftedAnnotation(mention, topLevel.get(mention.line)))
    .map(({ mention, written }) => ({
      name: mention.name,
      line: mention.line,
      attributes: Object.fromEntries(written.map(({ name, value }) => [name, value ?? true])),
    }))
}

/**
 * An attribute written in the source that `readAttribute` refuses (`url`,
 * `binding`, `attribute`), or whose address the page refuses to load (`http`,
 * see `isRefusedEmbed`), or an element that the slide leaves out (`element`,
 * see `isRefusedElement`).
 */
export interface AttributeMention {
  name: string
  reason: 'url' | 'binding' | 'http' | 'attribute' | 'element'
  /** 1-based line in the whole document. */
  line: number
  /** 0-based column of the attribute or of the element, and length of its text. */
  column: number
  length: number
}

const BLOCK_TAG_RE = /:+([a-z][\w-]*)$/i
// The longest directive name read before a `{…}` block, its colons included.
const MAX_TAG_LENGTH = 100

/** The directive that ends where the `{…}` block at `end` opens, with or without a label; `label` is the last `[` of the line before the block. */
function blockDirective(prose: string, end: number, label: number): { name: string, column: number } | undefined {
  // Another `]` closes that bracket in `[text :a[b] text]{…}`, whose attributes go to the span.
  const to = prose[end - 1] !== ']' ? end : label !== -1 && prose.indexOf(']', label) === end - 1 ? label : -1
  const from = Math.max(0, to - MAX_TAG_LENGTH)
  const match = to === -1 ? undefined : BLOCK_TAG_RE.exec(prose.slice(from, to))
  return match ? { name: match[1]!, column: from + match.index } : undefined
}

// The destination of a markdown link: between angle brackets, spaces included,
// or up to its first space, with one level of balanced parentheses. An escaped
// character is read apart, so that no link starts at an escaped bracket.
const MARKDOWN_LINK_RE = /\\.|(!?)\[(?:[^[\]\\]|\\.)*\]\(\s*(?:<([^<>\n]+)>|<?((?:[^\s()<>]|\([^\s()]*\))+))/g

/** A value written in the source: an attribute's, or the address of a markdown link or image. */
export interface ValueMention {
  /** The element the value goes to: the directive's name, `img` or `a`. */
  tag: string
  name: string
  value: string
  /** 1-based line in the whole document. */
  line: number
  /** 0-based column of the attribute or the address, and length of its text. */
  column: number
  length: number
  /** The rank of its `{…}` block in the deck, the same for the values of one block; undefined for the address of a link. */
  block?: number
  /**
   * For an attribute of a YAML head: the place of its value as written, inside
   * its quotes; undefined when the value cannot be rewritten in place (a block
   * scalar, a quoted value with an escape, a nested value).
   */
  head?: { written?: TextPlace }
}

/** The place of the value inside the text `name="value"` of an attribute, when it is written there without an escape. */
export function valuePlace(raw: readonly string[], mention: ValueMention): TextPlace | undefined {
  const text = raw[mention.line - 1]!.slice(mention.column, mention.column + mention.length)
  const equals = text.indexOf('=')
  if (equals === -1)
    return undefined
  const quoted = text[equals + 1] === '"' || text[equals + 1] === '\''
  const from = equals + 1 + (quoted ? 1 : 0)
  const written = text.slice(from, quoted ? -1 : undefined)
  return written === mention.value ? { line: mention.line, column: mention.column + from, length: written.length } : undefined
}

/** The place of a value of a YAML head inside its quotes, when it reads there as written. */
function writtenValue(lines: readonly string[], value: string, form: YamlValueForm, place?: TextPlace): TextPlace | undefined {
  if (!place || form === 'block')
    return undefined
  const inner = form === 'plain' ? place : { line: place.line, column: place.column + 1, length: place.length - 2 }
  return lines[inner.line - 1]!.slice(inner.column, inner.column + inner.length) === value ? inner : undefined
}

/**
 * The values written in the `{…}` block of a component, an annotation or a
 * span, and the addresses of the inline markdown links and images. Outside
 * the frontmatter, fenced code and inline code.
 */
export function valueMentions(raw: string): ValueMention[] {
  return writtenMentions(raw).filter((mention): mention is ValueMention => mention.value !== undefined)
}

/** The values of `valueMentions`, and the attributes written alone on a component, a link or a span. */
function writtenMentions(raw: string): Array<Omit<ValueMention, 'value'> & { value?: string }> {
  const mentions: Array<Omit<ValueMention, 'value'> & { value?: string }> = []
  const heads = yamlHeadsByBlock(raw)
  // The rank of the `{…}` block that follows a directive, by the place of the directive.
  const ranks = new Map<string, number>()
  let rank = 0
  for (const { line, prose } of proseLines(raw)) {
    let read = 0
    let label = -1
    for (const block of prose.matchAll(ATTRIBUTE_BLOCK_RE)) {
      for (const bracket of prose.slice(read, block.index).matchAll(/\\.|\[/g)) {
        if (bracket[0] === '[')
          label = read + bracket.index
      }
      read = block.index
      const directive = blockDirective(prose, block.index, label)
      const tag = directive?.name ?? (prose[block.index - 1] === ')' ? 'a' : 'span')
      const head = directive ? heads.get(`${line}:${directive.column}`) : undefined
      const fromHead = new Set(head?.attributes.map(attribute => unbound(attribute.name)))
      if (directive)
        ranks.set(`${line}:${directive.column}`, rank)
      for (const { name, value, column, length } of blockAttributes(block[1]!, block.index + 1)) {
        if ((value !== undefined || directive || /[\])]/.test(prose[block.index - 1] ?? '')) && !fromHead.has(unbound(name)))
          mentions.push({ tag, name, value, line, column, length, block: rank })
      }
      rank++
    }
    for (const link of prose.matchAll(MARKDOWN_LINK_RE)) {
      const [text, bang, bracketed, bare] = link
      if (text.startsWith('\\'))
        continue
      const url = bracketed ?? bare!
      const image = bang === '!'
      const end = link.index + text.length - (bracketed === undefined ? 0 : 1)
      mentions.push({ tag: image ? 'img' : 'a', name: image ? 'src' : 'href', value: url, line, column: end - url.length, length: url.length })
    }
  }
  const lines = raw.split('\n')
  for (const [place, head] of heads) {
    const block = ranks.get(place) ?? rank++
    for (const { name, value, line, column, length, form, valuePlace } of head.attributes)
      mentions.push({ tag: head.block.name, name, value, line, column, length, block, head: { written: writtenValue(lines, value, form, valuePlace) } })
  }
  // Stable: the order within a line stays the order of writing.
  return mentions.sort((a, b) => a.line - b.line)
}

/** The written attributes that the deck refuses, or whose address the page refuses to load. */
export function attributeMentions(raw: string): AttributeMention[] {
  const mentions: AttributeMention[] = []
  for (const { tag, name, value, line, column, length } of writtenMentions(raw)) {
    const reading = readAttribute(tag, name, value ?? true)
    if ('refused' in reading) {
      // An attribute written alone gives no address and no binding to refuse.
      if (value !== undefined || reading.refused === 'attribute')
        mentions.push({ name, reason: reading.refused, line, column, length })
    }
    else if (value !== undefined && isRefusedEmbed(tag, reading.name, reading.value)) {
      mentions.push({ name, reason: 'http', line, column, length })
    }
  }
  return mentions
}

// The opening tag of an HTML element as CommonMark reads it on one line: a name,
// then attributes, whose quoted values may hold `<` and `>`.
const HTML_OPENING_RE = /<([a-z][a-z\d]*)((?:\s+[a-z_:@.^][\w:@.^-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/iy
// The longest opening tag read, so that a line of `<` alone reads fast.
const MAX_HTML_OPENING_LENGTH = 1000
// The alternative text and the address of an image, and the address and the title of a link, which hold no element.
const LINK_TEXTS_RE = /!\[[^[\]]*\](?:\([^()]*\))?|\]\([^()]*\)/g
// A line that Markdown may read as code, outside a list and a block.
const INDENTED_RE = /^(?: {4}| {0,3}\t)/

const blank = (text: string) => ' '.repeat(text.length)

/** The opening HTML tags of a line, one after the other. */
function* htmlOpenings(prose: string): Generator<{ name: string, attributes: string, from: number, to: number }> {
  for (let from = prose.indexOf('<'); from !== -1;) {
    HTML_OPENING_RE.lastIndex = 0
    const match = prose[from - 1] === '\\' ? null : HTML_OPENING_RE.exec(prose.slice(from, from + MAX_HTML_OPENING_LENGTH))
    const to = from + (match?.[0].length ?? 1)
    if (match)
      yield { name: match[1]!.toLowerCase(), attributes: match[2]!, from, to }
    from = prose.indexOf('<', to)
  }
}

/**
 * The refused elements of a deck, written as a directive or as HTML, and the
 * refused attributes of its HTML elements. Each line is read alone, and what
 * the slide may show as a text is left out: an indented line, a tag over
 * several lines, the text of an image, an emoji written `:link:`.
 */
export function refusedMarkupMentions(raw: string): AttributeMention[] {
  const mentions: AttributeMention[] = []
  // Each line with spaces in place of what holds no element: these texts, then the tags.
  const outsideTags = new Map<number, string>()
  for (const { line, prose } of proseLines(raw)) {
    if (INDENTED_RE.test(prose))
      continue
    const written = prose.replace(LINK_TEXTS_RE, blank)
    let outside = ''
    for (const { name, attributes, from, to } of htmlOpenings(written)) {
      outside += written.slice(outside.length, from) + blank(written.slice(from, to))
      if (isRefusedElement(name)) {
        mentions.push({ name, reason: 'element', line, column: from, length: to - from })
        continue
      }
      for (const { name: attribute, value, column, length } of blockAttributes(attributes, from + 1 + name.length)) {
        const reading = readAttribute(name, attribute, value ?? true)
        if ('refused' in reading && reading.refused === 'attribute')
          mentions.push({ name: attribute, reason: 'attribute', line, column, length })
      }
    }
    outsideTags.set(line, outside + written.slice(outside.length))
  }
  for (const { name, line, column, length } of directiveMentions(raw)) {
    const outside = outsideTags.get(line)
    if (ONE_WORD_RE.test(name) && isRefusedElement(name) && outside?.[column] === ':' && outside[column + length] !== ':')
      mentions.push({ name: name.toLowerCase(), reason: 'element', line, column, length })
  }
  return outsideAttributeBlocks(raw, mentions.sort((a, b) => a.line - b.line || a.column - b.column))
}

/**
 * A `{…}` of attributes written so that MDC cannot read it as written: a
 * closing brace or quote missing, a value that holds its own quote or touches
 * the next attribute, which all show the directive as text, or a value between
 * typographic quotes, which MDC cuts at its first space.
 */
export interface MalformedAttributes {
  /** The name of the directive. */
  name: string
  reason: 'brace' | ValueFault | 'yaml'
  /** 1-based line in the whole document. */
  line: number
  /** 0-based column of the directive, and length of what it covers on its line. */
  column: number
  length: number
}

/** The directives whose attributes MDC cannot read, outside frontmatter and code. */
export function malformedAttributeMentions(raw: string): MalformedAttributes[] {
  const mentions: MalformedAttributes[] = []
  for (const { line, prose } of proseLines(raw)) {
    const ends = attributesEnds(prose)
    for (const match of prose.matchAll(DIRECTIVE_ATTRIBUTES_RE)) {
      const column = match.index + match[1]!.length
      const open = match.index + match[0].length
      const { close: end, fault } = ends(open)
      // MDC reads the attributes of an inline component on the next lines too, where a
      // value may close: only a quote or a missing space is sure to be a fault on the first one.
      const goesOn = match[2] === ':' && (typeof end === 'number' ? fault === 'quote' : match[4])
      const cut = fault === 'inner-quote' || fault === 'space' ? fault : undefined
      const reason = goesOn ? cut : typeof end === 'number' ? fault : end
      if (reason)
        mentions.push({ name: match[3]!, reason, line, column, length: (typeof end === 'number' ? end + 1 : prose.length) - column })
    }
  }
  for (const head of yamlHeads(raw)) {
    // A head left open takes in the rest of the text: its opening line says so better than the YAML error it causes.
    if (head.close === undefined)
      mentions.push({ name: head.block.name, reason: 'yaml', line: head.open, column: head.block.column, length: 3 })
    else if (head.error)
      mentions.push({ name: head.block.name, reason: 'yaml', line: head.error.line, column: head.error.column, length: head.error.length })
  }
  // Stable: the order within a line stays the order of writing.
  return mentions.sort((a, b) => a.line - b.line)
}

/** An attribute written in the `{…}` block of a component, placed in the source. */
export interface ComponentAttributeMention {
  /** The component as written: `Scheme`. */
  tag: string
  /** The attribute as written: `:arrows`, `size`. */
  name: string
  /** Undefined for an attribute written alone. */
  value?: string
  /** 1-based line in the whole document. */
  line: number
  /** 0-based column of the attribute, and length of its text. */
  column: number
  length: number
}

/** The attributes written in the `{…}` blocks of the directives, outside the frontmatter, fenced code and inline code. */
export function componentAttributeMentions(raw: string): ComponentAttributeMention[] {
  return [...writtenDirectives(raw)].flatMap(({ mention, written }) => written.map(attribute => ({ tag: mention.name, line: mention.line, ...attribute })))
}

// Attributes every element takes: MDC's `.class` and `#id` shorthands, and the HTML ones.
const PASSTHROUGH_ATTRIBUTE_RE = /^(?:[.#]|(?:class|id|style)$|(?:data|aria)-)/

/** A directive that declares its attributes: a registered component, or an annotation. */
export interface AttributedDirective {
  name: string
  attributes?: readonly ComponentAttribute[]
  docs?: string
}

/** The component or the annotation a deck names `tag`. */
export function attributedDirective(tag: string): AttributedDirective | undefined {
  const annotation = DECK_ANNOTATIONS.find(candidate => candidate.tag === tag)
  if (!annotation)
    return deckComponentNamed(tag)
  return { name: annotation.tag, attributes: annotation.tag === 'layout' ? LAYOUT_ATTRIBUTES : annotation.attributes, docs: annotation.docs }
}

/**
 * An attribute that its component leaves unused: a name it does not declare
 * (`unknown`), `"false"` written to a `true`/`false` attribute without the
 * colon (`false-text`), which the component reads as a text, so as true, or a
 * text attribute that holds no text (`no-value`, see `isValueless`), or a media
 * reference whose scheme no extension declares (`unknown-scheme`). Or an
 * attribute the component needs and the block leaves out (`missing`), placed
 * on the directive. Or an attribute of the `{…}` block that the YAML head writes
 * again (`duplicate`).
 */
export interface ComponentAttributeIssue {
  kind: 'unknown' | 'false-text' | 'no-value' | 'unknown-scheme' | 'missing' | 'duplicate'
  /** The component, by its declared name. */
  component: string
  /** The attribute as written, or as declared when it is missing. */
  name: string
  line: number
  column: number
  length: number
}

/**
 * The attributes of the components of a deck that the component leaves unused,
 * and those it needs and the deck leaves out, for the components that declare
 * their attributes. `layoutMentions` reports those of `:layout`, which
 * `readLayout` reads.
 */
export function componentAttributeIssues(raw: string): ComponentAttributeIssue[] {
  const issues: ComponentAttributeIssue[] = []
  for (const { mention: directive, written, overridden, malformed } of writtenDirectives(raw)) {
    const component = directive.name === 'layout' ? undefined : attributedDirective(directive.name)
    if (!component?.attributes)
      continue
    const place = { component: component.name, line: directive.line }
    for (const mention of overridden)
      issues.push({ kind: 'duplicate', ...place, name: mention.name, column: mention.column, length: mention.length })
    for (const mention of written) {
      const attribute = attributeNamed(component, mention.name)
      if (!attribute && (PASSTHROUGH_ATTRIBUTE_RE.test(mention.name) || /^(?:v-|@)/.test(mention.name)))
        continue
      // MDC gives an attribute written alone as `true`.
      const reading = mention.value === undefined ? { name: mention.name, value: true } : readAttribute(directive.name, mention.name, mention.value)
      const kind = malformed && !mention.line
        ? undefined
        : !attribute
            ? 'unknown'
            : attribute.boolean && !mention.name.startsWith(':') && mention.value === 'false'
              ? 'false-text'
              : !('name' in reading)
                  ? undefined
                  : isValueless(directive.name, reading.name, reading.value)
                    ? 'no-value'
                    : acceptsMediaReference(directive.name, reading.name) && parseMediaReference(reading.value)?.registered === false ? 'unknown-scheme' : undefined
      if (kind)
        issues.push({ kind, ...place, line: mention.line ?? place.line, name: mention.name, column: mention.column, length: mention.length })
    }
    for (const attribute of malformed ? [] : component.attributes) {
      if (attribute.required && !written.some(({ name }) => attributeNamed(component, name) === attribute))
        issues.push({ kind: 'missing', ...place, name: attribute.name, column: directive.column, length: directive.length })
    }
  }
  return issues
}
