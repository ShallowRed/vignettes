import type { EditorState, Text, TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import type { ParserId } from '@vignettes/core/deck'
import { ATX_RE, BLOCK_CLOSE_RE, BLOCK_OPEN_RE, blockEndAround, blocksAround, FENCE_RE, frontmatterLineCount, LIST_MARKER, THEMATIC_BREAK_RE } from '@vignettes/core/deck'
import { indentOf } from './editor-frontmatter'
import { templateSnippet } from './editor-snippets'

/**
 * Markdown insertion helpers for the writer toolbar. Each command edits the
 * document through the view's dispatch (single undoable transaction) and gives
 * focus back to the editor. A read-only editor ignores them, as the commands of
 * `@codemirror/commands` do: the shared draft is read-only until it arrives.
 */

/** Wrap the selection in `marker` (bold, italic, code…); no selection inserts a selected placeholder. */
export function wrapSelection(view: EditorView, marker: string, placeholder: string): void {
  if (view.state.readOnly)
    return
  const { from, to } = view.state.selection.main
  const selected = view.state.sliceDoc(from, to) || placeholder
  view.dispatch({
    changes: { from, to, insert: `${marker}${selected}${marker}` },
    selection: { anchor: from + marker.length, head: from + marker.length + selected.length },
  })
  view.focus()
}

/** Set the current line to heading `level`; the same level again removes it. */
export function setHeading(view: EditorView, level: number): void {
  if (view.state.readOnly)
    return
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  const stripped = line.text.replace(/^#{1,6} /, '')
  const current = (line.text.length - stripped.length - 1)
  const next = current === level ? stripped : `${'#'.repeat(level)} ${stripped}`
  view.dispatch({ changes: { from: line.from, to: line.to, insert: next } })
  view.focus()
}

/** Toggle a line prefix (`- `, `1. `, `> `) on the current line. */
export function toggleLinePrefix(view: EditorView, prefix: string): void {
  if (view.state.readOnly)
    return
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  view.dispatch(line.text.startsWith(prefix)
    ? { changes: { from: line.from, to: line.from + prefix.length, insert: '' } }
    : { changes: { from: line.from, insert: prefix } })
  view.focus()
}

// The address of a link or an image starts with the scheme a deck takes; the
// caret goes after it.
const URL_START = 'https://'

/** Turn the selection into a link, the caret in its address; no selection inserts `placeholder` as its text. */
export function insertLink(view: EditorView, placeholder: string): void {
  if (view.state.readOnly)
    return
  const { from, to } = view.state.selection.main
  const text = view.state.sliceDoc(from, to) || placeholder
  const insert = `[${text}](${URL_START})`
  const urlStart = from + text.length + 3
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: urlStart + URL_START.length },
  })
  view.focus()
}

/**
 * Clamp `pos` to never land inside the YAML frontmatter: a block dropped
 * between the `---` fences would corrupt the deck. Returns `pos` unchanged when
 * it already sits past the frontmatter (or when there is none).
 */
function safeInsertPos(doc: Text, pos: number): number {
  const end = frontmatterLineCount(doc.toString())
  return end ? Math.max(pos, doc.line(end).to) : pos
}

/** The text that an insertion replaces, and what it writes before and after the inserted block. */
interface BlockPlace {
  from: number
  to: number
  lead: string
  tail: string
  /** The indent of each line of the block. */
  indent: string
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

/**
 * Where a block goes over `from`–`to` so that it stands apart from the text
 * around it: after a blank line, at the column of the block that holds it, and
 * after the end of the list item around it. MDC reads a block written right
 * under a list item or a quote, or indented like the text of an item, into that item.
 */
function blockPlace({ doc }: EditorState, from: number, to: number): BlockPlace {
  const line = doc.lineAt(from)
  const column = blocksAround(doc.toString(), line.number + 1).at(-1)?.column ?? 0
  const indent = ' '.repeat(column)
  const itemEnd = itemEndBelow(doc, line.number, column)
  if (itemEnd !== undefined)
    return { from: itemEnd, to: itemEnd, lead: `\n\n${indent}`, tail: '', indent }
  const above = line.number > 1 ? doc.line(line.number - 1).text : ''
  const underText = above.trim() && !BLOCK_OPEN_RE.test(above) && !BLOCK_CLOSE_RE.test(above)
  const afterText = doc.sliceString(line.from, from).trim()
  const beforeText = doc.sliceString(to, doc.lineAt(to).to).trim()
  return {
    from: afterText ? from : line.from,
    to,
    lead: `${afterText ? '\n\n' : underText ? '\n' : ''}${indent}`,
    tail: beforeText ? `\n\n${indent}` : '',
    indent,
  }
}

/**
 * Insert a snippet template at `place`, in one transaction. `snippet` indents
 * the template like the line it lands on, so it lands on the line that `lead` starts.
 */
function insertTemplate(view: EditorView, { from, to, lead, tail }: Omit<BlockPlace, 'indent'>, template: string): void {
  const at = from + lead.length
  const around = view.state.update({ changes: { from, to, insert: lead + tail }, selection: { anchor: at } })
  templateSnippet(template)({
    state: around.state,
    dispatch: ({ changes, newSelection, effects }) => view.dispatch({
      changes: around.changes.compose(changes),
      selection: newSelection,
      effects,
      scrollIntoView: true,
    }),
  }, null, at, at)
  view.focus()
}

/**
 * Insert a snippet template (tabbable `${…}` placeholders) at the cursor, or
 * after the frontmatter that holds the cursor. A block of several lines gets
 * its own paragraph.
 */
export function insertSnippet(view: EditorView, template: string): void {
  if (view.state.readOnly)
    return
  const { from, to } = view.state.selection.main
  const pos = safeInsertPos(view.state.doc, from)
  if (pos === from && !template.includes('\n')) {
    templateSnippet(template)(view, null, from, to)
    view.focus()
    return
  }
  insertTemplate(view, blockPlace(view.state, pos, Math.max(pos, to)), template)
}

/** An `::Image` directive for an uploaded image at `at`, on its own paragraph, the caret after it. */
export function imageDirectiveInsertion(state: EditorState, at: number, src: string): TransactionSpec {
  const pos = safeInsertPos(state.doc, at)
  const { from, to, lead, tail, indent } = blockPlace(state, pos, pos)
  const image = `${lead}::Image{src="${src}" alt=""}\n${indent}::`
  return { changes: { from, to, insert: image + (tail || '\n') }, selection: { anchor: from + image.length + 1 } }
}

/**
 * The end of the line after which a new slide goes: the caret's line, or the
 * line that closes the block around it, so the slide stays out of that block.
 */
function slideInsertPos(state: EditorState): number {
  const { doc } = state
  const line = doc.lineAt(state.selection.main.head)
  const end = blockEndAround(doc.toString(), line.number)
  return safeInsertPos(doc, end ? doc.line(end).to : line.to)
}

/**
 * A slide template fitted to the parser of the deck: split by headings, the
 * heading opens the slide and the leading `---` would add an empty one; split
 * by `---`, a content slide takes `###`, since a short `##` slide is a section.
 */
export function slideTemplateFor(template: string, parser: ParserId, section = false): string {
  if (parser === 'heading')
    return template.replace(/^---\n\n(?=#)/, '')
  return section ? template : template.replace(/^---\n\n## /, '---\n\n### ')
}

/** Insert a whole-slide template on its own paragraph after the current line, out of any block. */
export function insertSlideTemplate(view: EditorView, template: string): void {
  if (view.state.readOnly)
    return
  const pos = slideInsertPos(view.state)
  insertTemplate(view, { from: pos, to: pos, lead: '\n\n', tail: '' }, template)
}

/** Insert a Markdown image, the caret in its address; no selection inserts `placeholder` as its alternative text. */
export function insertImage(view: EditorView, placeholder: string): void {
  if (view.state.readOnly)
    return
  const { from, to } = view.state.selection.main
  const alt = view.state.sliceDoc(from, to) || placeholder
  const insert = `![${alt}](${URL_START})`
  const urlStart = from + alt.length + 4
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: urlStart + URL_START.length },
  })
  view.focus()
}

/** Start a new slide: a `---` separator on its own paragraph after the current line, out of any block. */
export function insertSlideBreak(view: EditorView): void {
  if (view.state.readOnly)
    return
  const pos = slideInsertPos(view.state)
  const insert = '\n\n---\n\n'
  view.dispatch({
    changes: { from: pos, insert },
    selection: { anchor: pos + insert.length },
  })
  view.focus()
}
