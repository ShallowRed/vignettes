import type { EditorState, Extension, Range } from '@codemirror/state'
import type { DecorationSet, ViewUpdate } from '@codemirror/view'
import type { Translate } from '../config/editor-reference'
import { codeFolding, foldEffect, foldGutter, foldKeymap, foldService, unfoldAll } from '@codemirror/language'
import { Prec, RangeSet, StateField } from '@codemirror/state'
import { Decoration, EditorView, gutterLineClass, GutterMarker, keymap, lineNumbers, MatchDecorator, ViewPlugin } from '@codemirror/view'
import { deckOutline, frontmatterLineCount, parserIdFor, slideOpenings, slideTitle, splitFrontmatter, yamlHeads } from '@vignettes/core/deck'

/**
 * The deck structure in the markdown pane: line numbers, the lines of the slide
 * under the caret, a fold per slide and per frontmatter, and colors for the MDC
 * components and their attributes.
 */

/** Lines of one slide, its separator included (1-based, inclusive). */
export interface SlideBlock {
  from: number
  to: number
}

interface DeckStructure {
  /** Last line of the frontmatter, 0 without one. */
  frontmatterEnd: number
  /** The lines inside the YAML heads of the blocks, between their `---` lines. */
  headLines: ReadonlySet<number>
  /**
   * The slides, those still empty included. `opened`: the first line of the block
   * is the separator that opens the slide. `startLine`: the first line for which
   * the preview shows the slide, or the separator of a slide still empty.
   */
  blocks: (SlideBlock & { opened: boolean, startLine: number })[]
}

export const HEADING_RE = /^(#{1,6})\s/

/** The lines of YAML in a deck of `lineCount` lines, as the core reads its frontmatter and the heads of its blocks. */
export function yamlLines(text: string, lineCount: number): Pick<DeckStructure, 'frontmatterEnd' | 'headLines'> {
  const frontmatterEnd = frontmatterLineCount(text)
  const headLines = new Set<number>()
  for (const { open, close } of yamlHeads(text)) {
    for (let line = open + 1; line < (close ?? lineCount + 1); line++)
      headLines.add(line)
  }
  return { frontmatterEnd, headLines }
}

function readStructure(state: EditorState): DeckStructure {
  const text = state.doc.toString()
  const openings = slideOpenings(text, parserIdFor(splitFrontmatter(text).data))
  const doc = state.doc
  // A slide opened by a separator shows it as its first line.
  const starts = openings.map(({ startLine, separatorLine }) => separatorLine ?? startLine)
  const blocks = openings
    .map(({ startLine, separatorLine }, index) => ({ from: starts[index]!, to: (starts[index + 1] ?? doc.lines + 1) - 1, opened: separatorLine !== undefined, startLine }))
    .filter(block => block.from <= doc.lines && block.to >= block.from)
  return { ...yamlLines(text, doc.lines), blocks }
}

const structureField = StateField.define<DeckStructure>({
  create: readStructure,
  update: (value, tr) => tr.docChanged ? readStructure(tr.state) : value,
})

function blockAt<Block extends SlideBlock>(blocks: Block[], line: number): Block | undefined {
  let found: Block | undefined
  for (const block of blocks) {
    if (block.from > line)
      break
    found = block
  }
  return found
}

function slideBlockAt(state: EditorState, line: number): SlideBlock | undefined {
  return blockAt(state.field(structureField).blocks, line)
}

/**
 * The lines and the text of the slide that the preview shows for the caret on
 * `line`, or of the one still empty that holds it, without the separator that
 * opens it: `from` is the line after the separator. A line above the first
 * slide, in the frontmatter or under it, gives the first slide.
 */
export function slideContentAt(state: EditorState, line: number): SlideBlock & { text: string } | undefined {
  const { blocks } = state.field(structureField)
  const block = blocks.findLast(({ startLine }) => startLine <= line) ?? blocks[0]
  if (!block)
    return undefined
  const { doc } = state
  const from = block.opened ? block.from + 1 : block.from
  return { from, to: block.to, text: from > block.to ? '' : doc.sliceString(doc.line(from).from, doc.line(block.to).to) }
}

/** Whether `pos` is above the first slide: in the frontmatter, right under it, or on the separator of a first slide that holds text. */
export function isAboveSlides(state: EditorState, pos: number): boolean {
  const [first] = state.field(structureField).blocks
  return Boolean(first && state.doc.lineAt(pos).number < first.startLine)
}

/** The first slide of the deck, whose `contentFrom` takes the caret out of the frontmatter. */
export function firstSlide(state: EditorState) {
  const text = state.doc.toString()
  return deckOutline(text, parserIdFor(splitFrontmatter(text).data)).at(0)
}

// ── Current slide ────────────────────────────────────────────────────────────

const currentLine = Decoration.line({ class: 'cm-current-slide' })
const currentGutter = new class extends GutterMarker {
  override elementClass = 'cm-current-slide-gutter'
}()

interface CurrentSlide {
  lines: DecorationSet
  gutter: RangeSet<GutterMarker>
}

function markCurrentSlide(state: EditorState): CurrentSlide {
  const block = slideBlockAt(state, state.doc.lineAt(state.selection.main.head).number)
  const lines: Range<Decoration>[] = []
  const gutter: Range<GutterMarker>[] = []
  if (block) {
    for (let n = block.from; n <= block.to; n++) {
      const from = state.doc.line(n).from
      lines.push(currentLine.range(from))
      gutter.push(currentGutter.range(from))
    }
  }
  return { lines: Decoration.set(lines), gutter: RangeSet.of(gutter) }
}

const currentSlideField = StateField.define<CurrentSlide>({
  create: markCurrentSlide,
  update: (value, tr) => tr.docChanged || tr.selection ? markCurrentSlide(tr.state) : value,
  provide: field => [
    EditorView.decorations.from(field, value => value.lines),
    gutterLineClass.from(field, value => value.gutter),
  ],
})

// ── Folding ─────────────────────────────────────────────────────────────────

/** The last line of a range that holds text, or its first line: a fold and a new slide leave the blank lines out. */
export function lastFilledLine(state: EditorState, from: number, to: number): number {
  let n = to
  while (n > from && !state.doc.line(n).text.trim())
    n--
  return n
}

/** The first line of a range that holds text, where its fold marker sits. */
export function firstFilledLine(state: EditorState, from: number, to: number): number {
  let n = from
  while (n < to && !state.doc.line(n).text.trim())
    n++
  return n
}

function foldRange(state: EditorState, line: number, to: number) {
  const end = lastFilledLine(state, line, to)
  return end > line ? { from: state.doc.line(line).to, to: state.doc.line(end).to } : null
}

/**
 * The frontmatter with the blank line that follows it: what a person writes
 * beside its fold then comes on the first slide, and not on the line that
 * closes the frontmatter.
 */
function frontmatterRange(state: EditorState) {
  const { frontmatterEnd } = state.field(structureField)
  if (!frontmatterEnd)
    return null
  const { doc } = state
  const blank = frontmatterEnd < doc.lines && !doc.line(frontmatterEnd + 1).text.trim()
  return { from: doc.line(1).to, to: doc.line(blank ? frontmatterEnd + 1 : frontmatterEnd).to }
}

/**
 * Folds, in order: the frontmatter, each slide from its first line, and a
 * heading inside a slide up to the next heading of its level or the slide end.
 * Markdown's own heading fold would run past the slide separators.
 */
const slideFolding = Prec.high(foldService.of((state, lineStart) => {
  const { frontmatterEnd, blocks } = state.field(structureField)
  const line = state.doc.lineAt(lineStart)
  if (line.number === 1 && frontmatterEnd)
    return frontmatterRange(state)
  const block = blockAt(blocks, line.number)
  if (!block)
    return null
  if (firstFilledLine(state, block.from, block.to) === line.number)
    return foldRange(state, line.number, block.to)
  if (line.number < firstFilledLine(state, block.from, block.to))
    return null
  const heading = HEADING_RE.exec(line.text)
  if (!heading)
    return null
  let end = block.to
  for (let n = line.number + 1; n <= block.to; n++) {
    const next = HEADING_RE.exec(state.doc.line(n).text)
    if (next && next[1]!.length <= heading[1]!.length) {
      end = n - 1
      break
    }
  }
  return foldRange(state, line.number, end)
}))

interface FoldSummary {
  label: string
  lines: number
}

/** What a folded range stands for: its slide title, or `frontmatterLabel`. */
export function foldSummary(state: EditorState, range: { from: number, to: number }, frontmatterLabel: string): FoldSummary {
  const first = state.doc.lineAt(range.from)
  const last = state.doc.lineAt(range.to)
  const lines = last.number - first.number
  if (first.number === 1)
    return { label: frontmatterLabel, lines }
  const block = blockAt(state.field(structureField).blocks, first.number)
  if (block?.from !== first.number || !block.opened || first.number === last.number)
    return { label: '', lines }
  return { label: slideTitle(state.sliceDoc(state.doc.line(first.number + 1).from, last.to))?.text ?? '', lines }
}

function folding(t: Translate): Extension {
  const frontmatterLabel = t('editor.folds.frontmatter')
  const unfoldLabel = t('editor.folds.unfold')
  return [
    codeFolding({
      preparePlaceholder: (state, range) => foldSummary(state, range, frontmatterLabel),
      placeholderDOM: (_view, onclick, prepared: FoldSummary) => {
        const element = document.createElement('span')
        element.className = 'cm-slide-fold'
        element.title = unfoldLabel
        element.onclick = onclick
        if (prepared.label) {
          const label = document.createElement('span')
          label.className = 'cm-slide-fold__label'
          label.textContent = prepared.label
          element.append(label)
        }
        const count = document.createElement('span')
        count.className = 'cm-slide-fold__count'
        count.textContent = t('editor.folds.lineCount', prepared.lines)
        element.append(count)
        return element
      },
    }),
    foldGutter({
      markerDOM: (open) => {
        const marker = document.createElement('span')
        marker.className = `cm-fold-marker${open ? '' : ' cm-fold-marker--closed'}`
        marker.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m6 9l6 6l6-6"/></svg>'
        return marker
      },
    }),
    keymap.of(foldKeymap),
  ]
}

/**
 * Takes the caret to the first slide of a deck that opens: a button of the
 * toolbar pressed before any click in the text then leaves the frontmatter and
 * the title whole.
 */
export function openOnFirstSlide(view: EditorView): void {
  view.dispatch({ selection: { anchor: firstSlide(view.state)?.contentFrom ?? view.state.doc.length } })
}

/** Folds every slide except the one under the caret, and the frontmatter. */
export function foldOtherSlides(view: EditorView): void {
  const { state } = view
  const { blocks } = state.field(structureField)
  const current = slideBlockAt(state, state.doc.lineAt(state.selection.main.head).number)
  const frontmatter = frontmatterRange(state)
  const effects = frontmatter ? [foldEffect.of(frontmatter)] : []
  for (const block of blocks) {
    if (block === current)
      continue
    const range = foldRange(state, firstFilledLine(state, block.from, block.to), block.to)
    if (range)
      effects.push(foldEffect.of(range))
  }
  view.dispatch({ effects })
}

export { unfoldAll }

// ── MDC components ──────────────────────────────────────────────────────────

const componentName = Decoration.mark({ class: 'cm-mdc-name' })
const attributeName = Decoration.mark({ class: 'cm-mdc-attribute' })
const attributeValue = Decoration.mark({ class: 'cm-mdc-value' })
const blockClose = Decoration.mark({ class: 'cm-mdc-close' })

// `:name` and a block `::name` of any number of colons, at the start of a line
// or after a space, with their `{…}` attributes; a line of colons closes a block.
const COMPONENT_RE = /(^|\s)(:+[A-Z][\w-]*)(\{[^}\n]*\})?|^\s*:{2,}\s*$/gi
const ATTRIBUTE_RE = /(:?[\w-]+)(?:=("[^"]*"|'[^']*'|[^\s}]+))?/g

const components = new MatchDecorator({
  regexp: COMPONENT_RE,
  decorate: (add, from, _to, match) => {
    if (!match[2]) {
      add(from, _to, blockClose)
      return
    }
    const nameFrom = from + match[1]!.length
    add(nameFrom, nameFrom + match[2].length, componentName)
    if (!match[3])
      return
    const bracesFrom = nameFrom + match[2].length
    const inner = match[3].slice(1, -1)
    for (const attribute of inner.matchAll(ATTRIBUTE_RE)) {
      const at = bracesFrom + 1 + attribute.index
      add(at, at + attribute[1]!.length, attributeName)
      if (attribute[2]) {
        const valueFrom = at + attribute[0].length - attribute[2].length
        add(valueFrom, valueFrom + attribute[2].length, attributeValue)
      }
    }
  },
})

const componentHighlight = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) {
    this.decorations = components.createDeco(view)
  }

  update(update: ViewUpdate) {
    this.decorations = components.updateDeco(update, this.decorations)
  }
}, { decorations: plugin => plugin.decorations })

// ── YAML lines ──────────────────────────────────────────────────────────────

// The lines of the frontmatter and of the YAML head of a block.
const yamlLine = Decoration.mark({ class: 'cm-yaml-line' })
const yamlKey = Decoration.mark({ class: 'cm-yaml-key' })
const yamlString = Decoration.mark({ class: 'cm-yaml-string' })
const yamlLiteral = Decoration.mark({ class: 'cm-yaml-literal' })
const yamlComment = Decoration.mark({ class: 'cm-yaml-comment' })

// A `key: value` or `- value` line; the rest splits into value and comment.
const YAML_LINE_RE = /^(\s*)(?:(- )|([\w.-]+)(:))(.*)$/g
const YAML_LITERAL_RE = /^(?:true|false|null|~|-?\d+(?:\.\d+)?)$/
const YAML_STRING_RE = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')$/

const yamlLineMarks = new MatchDecorator({
  regexp: YAML_LINE_RE,
  decorate: (add, from, to, match, view) => {
    const { frontmatterEnd, headLines } = view.state.field(structureField)
    const line = view.state.doc.lineAt(from).number
    if ((line <= 1 || line >= frontmatterEnd) && !headLines.has(line))
      return
    if (to > from)
      add(from, to, yamlLine)
    let at = from + match[1]!.length
    if (match[3]) {
      add(at, at + match[3].length, yamlKey)
      at += match[3].length + 1
    }
    else {
      at += 2
    }
    const rest = match[5]!
    const hash = rest.search(/(?:^|\s)#/)
    const valuePart = hash === -1 ? rest : rest.slice(0, hash)
    const value = valuePart.trim()
    const valueFrom = at + valuePart.length - valuePart.trimStart().length
    if (value && (YAML_STRING_RE.test(value) || YAML_LITERAL_RE.test(value)))
      add(valueFrom, valueFrom + value.length, YAML_STRING_RE.test(value) ? yamlString : yamlLiteral)
    if (hash !== -1) {
      const commentFrom = at + rest.indexOf('#', hash)
      add(commentFrom, at + rest.length, yamlComment)
    }
  },
})

const yamlLinesKey = ({ frontmatterEnd, headLines }: DeckStructure) => `${frontmatterEnd}:${[...headLines].join(',')}`

const yamlHighlight = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  linesKey: string
  constructor(view: EditorView) {
    this.decorations = yamlLineMarks.createDeco(view)
    this.linesKey = yamlLinesKey(view.state.field(structureField))
  }

  update(update: ViewUpdate) {
    const linesKey = yamlLinesKey(update.state.field(structureField))
    // A moved `---` changes which lines are YAML.
    this.decorations = linesKey === this.linesKey
      ? yamlLineMarks.updateDeco(update, this.decorations)
      : yamlLineMarks.createDeco(update.view)
    this.linesKey = linesKey
  }
}, { decorations: plugin => plugin.decorations })

/** Everything the pane adds to CodeMirror for the deck structure. */
export function deckStructure(t: Translate): Extension[] {
  return [
    structureField,
    lineNumbers(),
    folding(t),
    slideFolding,
    currentSlideField,
    componentHighlight,
    yamlHighlight,
  ]
}
