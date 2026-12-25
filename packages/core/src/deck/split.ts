import type { ScannedLine } from './scan.ts'
import type { ParserId } from './schema.ts'
import { ANNOTATION_TAGS, componentKey, NOTES_COMPONENT } from './components.ts'
import { frontmatterLineCount } from './frontmatter.ts'
import { ATX_RE, COMPONENT_LINE_RE, inlineCode, MARKDOWN_IMAGE_LINE_RE, OTHER_BLOCK_RE, scan } from './scan.ts'
import { headingTextRange, lineStarts } from './text-edits.ts'

/**
 * The slide boundaries of a deck, read from its markdown text: the one
 * definition the renderers, the editor and the catalog share. A boundary is a
 * top-level line: fenced code and MDC block components (`::Name` … `::`) are
 * read as the content of the slide they sit in, as the MDC parser nests them.
 *
 * `heading`: the first `#` opens the title slide, which the next `##` closes;
 * outside it, a `##` or a thematic break opens a horizontal slide, and a
 * thematic break stays in the slide it opens. A `###` stacks a vertical slide
 * unless it opens its section. Setext headings (`===` or `---` under a
 * paragraph) read as `#` and `##`, and take their paragraph with them.
 *
 * `separator`: a `---` line opens a horizontal slide and a `----` line a
 * vertical one; the separator lines belong to no slide.
 */
export interface SlideSource {
  /** Reveal horizontal index. */
  h: number
  /** Reveal vertical index within the horizontal stack (0 when not stacked). */
  v: number
  /** 1-based line of the slide's first source line in the whole document. */
  startLine: number
  /**
   * 1-based line of the separator that opens the slide: the thematic break
   * that is its first line, or the `---` or `----` line before it in `separator`.
   */
  separatorLine?: number
  /** The slide's markdown. */
  text: string
}

interface Section {
  start: number
  verticals: number[]
}

function headingSections(scanned: ScannedLine[]): Section[] {
  const sections: Section[] = []
  let current: (Section & { firstContent?: number }) | undefined
  let sawTitle = false
  let inTitle = false

  // Content written before `start` in the current section, which a new heading closes.
  const hasContentBefore = (start: number) => current?.firstContent !== undefined && current.firstContent < start
  const openAt = (start: number) => {
    if (current && !hasContentBefore(start)) {
      current.start = Math.min(current.start, start)
      return
    }
    current = { start, verticals: [], firstContent: start }
    sections.push(current)
  }

  for (const line of scanned) {
    if (line.kind === 'blank')
      continue
    const start = line.from ?? line.index

    if (line.kind === 'h1' && !sawTitle) {
      sawTitle = true
      inTitle = true
      openAt(start)
    }
    else {
      if (line.kind === 'h2' && inTitle)
        inTitle = false
      if (!inTitle && (line.kind === 'h2' || line.kind === 'break'))
        openAt(start)
      else if (line.kind === 'h3' && hasContentBefore(start))
        current!.verticals.push(start)
      else if (!current)
        openAt(start)
    }
    current!.firstContent ??= start
  }
  return sections
}

function headingSlides(lines: string[], scanned: ScannedLine[]): SlideSource[] {
  const sections = headingSections(scanned)
  const breaks = new Set(scanned.filter(line => line.kind === 'break').map(line => line.index))
  const slides: SlideSource[] = []
  sections.forEach((section, h) => {
    const end = sections[h + 1]?.start ?? lines.length
    const starts = [section.start, ...section.verticals]
    starts.forEach((start, v) => {
      const stop = starts[v + 1] ?? end
      const separatorLine = breaks.has(start) ? { separatorLine: start + 1 } : {}
      slides.push({ h, v, startLine: start + 1, ...separatorLine, text: lines.slice(start, stop).join('\n') })
    })
  })
  return slides
}

interface Range { start: number, end: number }

const isSeparator = ({ kind, text }: ScannedLine, separator: string) => kind !== 'nested' && text === separator

function splitAt(scanned: ScannedLine[], range: Range, separator: string): Range[] {
  const parts: Range[] = []
  let start = range.start
  const first = scanned[0]?.index ?? 0
  for (const line of scanned.slice(range.start - first, range.end - first)) {
    if (isSeparator(line, separator)) {
      parts.push({ start, end: line.index })
      start = line.index + 1
    }
  }
  parts.push({ start, end: range.end })
  return parts
}

function separatorSlides(lines: string[], scanned: ScannedLine[], from: number): SlideSource[] {
  const filled = (range: Range) => lines.slice(range.start, range.end).some(line => line.trim())
  const slides: SlideSource[] = []
  let h = 0
  for (const horizontal of splitAt(scanned, { start: from, end: lines.length }, '---').filter(filled)) {
    const verticals = splitAt(scanned, horizontal, '----').filter(filled)
    // A single vertical part keeps its whole section, as the MDC parser received it.
    const parts = verticals.length > 1 ? verticals : [horizontal]
    parts.forEach((part, v) => {
      // A part after the frontmatter starts on the line after its separator.
      const separatorLine = part.start > from ? { separatorLine: part.start } : {}
      slides.push({ h, v, startLine: part.start + 1, ...separatorLine, text: lines.slice(part.start, part.end).join('\n') })
    })
    h += 1
  }
  return slides
}

interface Cut {
  raw: string
  parser: ParserId
  slides: readonly SlideSource[]
  /** The 1-based lines of the separators; none in a deck cut by its headings, where a break is the text of the slide it opens. */
  separators: readonly number[]
}

// The editor reads the slides of the same text several times per keystroke:
// the last cut is kept.
let lastCut: Cut | undefined

function cut(raw: string, parser: ParserId): Cut {
  if (lastCut?.raw === raw && lastCut.parser === parser)
    return lastCut
  const lines = raw.split('\n')
  const from = frontmatterLineCount(raw)
  const scanned = scan(lines, from)
  lastCut = parser === 'separator'
    ? { raw, parser, slides: separatorSlides(lines, scanned, from), separators: scanned.filter(line => isSeparator(line, '---') || isSeparator(line, '----')).map(line => line.index + 1) }
    : { raw, parser, slides: headingSlides(lines, scanned), separators: [] }
  return lastCut
}

export function splitSlides(raw: string, parser: ParserId): readonly SlideSource[] {
  return cut(raw, parser).slides
}

/** The rank of the slide that holds the 1-based `line`, -1 before the first one. */
export function slideIndexAt(slides: readonly Pick<SlideSource, 'startLine'>[], line: number): number {
  let from = 0
  let to = slides.length
  while (from < to) {
    const middle = (from + to) >> 1
    if (slides[middle]!.startLine <= line)
      from = middle + 1
    else
      to = middle
  }
  return from - 1
}

/** A slide's position, first source line and separator line, for the editor and the catalog. */
export interface SlideRange {
  startLine: number
  separatorLine?: number
  h: number
  v: number
}

/** The slide positions of a deck; an empty deck keeps one slide, after its frontmatter. */
export function slideRanges(raw: string, parser: ParserId): SlideRange[] {
  const ranges = splitSlides(raw, parser).map(({ startLine, separatorLine, h, v }) => ({ startLine, ...(separatorLine ? { separatorLine } : {}), h, v }))
  return ranges.length ? ranges : [{ startLine: frontmatterLineCount(raw) + 1, h: 0, v: 0 }]
}

/**
 * Where the slides of a deck start, with one for each separator: a person opens
 * a slide before writing in it, and the deck shows it once it holds text. A
 * slide that the deck does not show yet starts at its separator.
 */
export function slideOpenings(raw: string, parser: ParserId): Pick<SlideRange, 'startLine' | 'separatorLine'>[] {
  const ranges = slideRanges(raw, parser)
  const shown = new Set(ranges.map(({ separatorLine }) => separatorLine))
  const waiting = cut(raw, parser).separators.filter(line => !shown.has(line)).map(line => ({ startLine: line, separatorLine: line }))
  return [...ranges, ...waiting].sort((a, b) => a.startLine - b.startLine)
}

/** The offset in `raw` where the text of the slide at `h`, `v` starts, with that text. */
export function slideSourceAt(raw: string, parser: ParserId, h: number, v: number): { from: number, text: string } | undefined {
  const source = splitSlides(raw, parser).find(slide => slide.h === h && slide.v === v)
  if (!source)
    return undefined
  return { from: lineStarts(raw)[source.startLine - 1]!, text: source.text }
}

// The annotations a section keeps: `:layout` brings a media or a grid, so a
// slide that names one is a content slide.
const SECTION_ANNOTATION_RE = new RegExp(`^\\s*:(?:${ANNOTATION_TAGS.filter(tag => tag !== 'layout').join('|')})\\{[^}]*\\}\\s*$`)
const BLOCK_COMPONENT_RE = /^[ \t]*(:{2,})([a-z][\w-]*)(?:[^\w\n-][^\n]*)?\n[\s\S]*?^[ \t]*\1[ \t]*$/gim
const COMMENT_RE = /^\s*<!--.*-->\s*$/

const SECTION_TEXT_MAX_LENGTH = 140

/** Whether a line holds a component or an image alone. */
function isStandalone(line: string): boolean {
  return MARKDOWN_IMAGE_LINE_RE.test(line) || COMPONENT_LINE_RE.test(line)
}

// An escaped character, a line break, an html tag or comment, the address of a
// link, the attributes and the name of a component, and the marks.
const MARKUP_RE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])|(<br\s*\/?>)|<(?:\/?[a-z][^<>]*|!--.*?--)>|\]\([^)]*\)|\{[^}]*\}|:[a-z][\w-]*|[[\]]|\*+|_+/gi
const WORD_RE = /[\p{L}\p{N}]/u

/**
 * Whether a mark found in the line is text: a `:name` that follows a character,
 * and a run of `*` or `_` between two spaces, inside a word for `_`, or alone of
 * its kind.
 */
function isText(line: string, at: number, mark: string): boolean {
  const before = line[at - 1] ?? ' '
  const after = line[at + mark.length] ?? ' '
  if (mark.startsWith(':'))
    return before.trim() !== ''
  if (!/^[*_]/.test(mark))
    return false
  return (!before.trim() && !after.trim())
    || (mark.startsWith('_') && WORD_RE.test(before) && WORD_RE.test(after))
    || line.indexOf(mark) === line.lastIndexOf(mark)
}

/**
 * The text a reader sees of a markdown line: no link targets, attributes,
 * component names or markup. It pairs no `*` or `_`, so a mark left alone among
 * others goes with them.
 */
function displayedText(line: string): string {
  const shown = (from: number, to: number) => line.slice(from, to).replace(MARKUP_RE, (markup, escaped: string | undefined, lineBreak: string | undefined, at: number) => {
    if (escaped !== undefined || lineBreak)
      return escaped ?? ' '
    return isText(line, from + at, markup) ? markup : ''
  })
  const parts: string[] = []
  let read = 0
  for (const { from, to, ticks } of inlineCode(line)) {
    parts.push(shown(read, from), line.slice(from + ticks, to - ticks))
    read = to
  }
  return [...parts, shown(read, line.length)].join('').trim()
}

/**
 * Whether a slide is a section: its first heading is a `##`, and the slide
 * holds besides it at most one paragraph of text of at most 140 characters,
 * its speaker notes and the annotations other than `:layout`. A `##` slide
 * with more content is a content slide. `text` is the markdown of one slide,
 * as `splitSlides` gives it.
 */
export function isSectionSlide(text: string): boolean {
  const withoutNotes = text.replace(BLOCK_COMPONENT_RE, (block, _colons, name: string) =>
    componentKey(name) === componentKey(NOTES_COMPONENT) ? '' : block)
  let heading = false
  const paragraphs: string[] = []
  let inParagraph = false
  for (const line of scan(withoutNotes.split('\n'), 0)) {
    if (line.kind === 'blank' || line.kind === 'break' || SECTION_ANNOTATION_RE.test(line.text) || COMMENT_RE.test(line.text)) {
      inParagraph = false
      continue
    }
    if (line.kind === 'h2' && !heading) {
      heading = true
      // A setext heading lifts the paragraph above its underline.
      if (line.from !== undefined)
        paragraphs.pop()
      inParagraph = false
      continue
    }
    if (line.kind !== 'text' || OTHER_BLOCK_RE.test(line.text) || isStandalone(line.text))
      return false
    const text = displayedText(line.text)
    if (inParagraph)
      paragraphs[paragraphs.length - 1] += ` ${text}`
    else
      paragraphs.push(text)
    inParagraph = true
  }
  return heading && paragraphs.length <= 1 && (paragraphs[0]?.length ?? 0) <= SECTION_TEXT_MAX_LENGTH
}

/** The title of a slide: what a reader sees of it, and where its source sits in the slide text, marks left out. */
export interface SlideTitle {
  text: string
  from: number
  to: number
  underlined: boolean
}

/**
 * The first heading of a slide, as `splitSlides` cuts its text: a `#` heading
 * of any level, or a setext heading inside the slide, out of fenced code and
 * MDC blocks. An empty first heading gives no title.
 */
export function slideTitle(text: string): SlideTitle | undefined {
  const lines = text.split('\n')
  const starts = lineStarts(text)
  for (const line of scan(lines, 0)) {
    const underlined = line.from !== undefined
    if (line.kind === 'nested' || (!underlined && !ATX_RE.test(line.text)))
      continue
    const range = underlined
      ? { from: starts[line.from!]!, to: starts[line.index]! - 1 }
      : { from: starts[line.index]! + headingTextRange(line.text)!.from, to: starts[line.index]! + headingTextRange(line.text)!.to }
    const source = text.slice(range.from, range.to)
    const from = range.from + source.length - source.trimStart().length
    const to = range.to - (source.length - source.trimEnd().length)
    if (from >= to)
      return undefined
    return { text: displayedText(text.slice(from, to)).replace(/\s+/g, ' '), from, to, underlined }
  }
  return undefined
}
