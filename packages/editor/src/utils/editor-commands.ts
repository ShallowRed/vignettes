import type { EditorState, TransactionSpec } from '@codemirror/state'
import type { ParserId } from '@vignettes/core/deck'
import type { InsertionPlace } from './editor-places'
import { clearSnippet } from '@codemirror/autocomplete'
import { EditorSelection } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { splitSlides } from '@vignettes/core/deck'
import { ANNOTATION_RE, annotationPlace, blockPlace, slideInsertPlace, slideSpan, touchesBelow } from './editor-places'
import { templateSnippet } from './editor-snippets'

/**
 * Markdown insertion helpers for the writer toolbar. Each command edits the
 * document through the view's dispatch (single undoable transaction), shows what
 * it writes and gives focus back to the editor. A read-only editor ignores them,
 * as the commands of `@codemirror/commands` do: the shared draft is read-only
 * until it arrives.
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
    scrollIntoView: true,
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
  view.dispatch({ changes: { from: line.from, to: line.to, insert: next }, scrollIntoView: true })
  view.focus()
}

/** Toggle a line prefix (`- `, `1. `, `> `) on the current line. */
export function toggleLinePrefix(view: EditorView, prefix: string): void {
  if (view.state.readOnly)
    return
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  const changes = line.text.startsWith(prefix)
    ? { from: line.from, to: line.from + prefix.length, insert: '' }
    : { from: line.from, insert: prefix }
  view.dispatch({ changes, scrollIntoView: true })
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
    scrollIntoView: true,
  })
  view.focus()
}

/**
 * Insert a snippet template at `place`, in one transaction, and bring it on
 * screen whole, or its start when it is taller than the pane. `snippet` indents
 * the template like the line it lands on, so it lands on the line that `lead` starts.
 */
function insertTemplate(view: EditorView, { from, to, lead, tail }: InsertionPlace, template: string): void {
  // The template that the caret was in would take the block as one of its texts.
  clearSnippet(view)
  const at = from + lead.length
  const around = view.state.update({ changes: { from, to, insert: lead + tail }, selection: { anchor: at } })
  templateSnippet(template)({
    state: around.state,
    dispatch: ({ changes, newSelection, effects }) => view.dispatch({
      changes: around.changes.compose(changes),
      selection: newSelection,
      effects: [...effects, EditorView.scrollIntoView(EditorSelection.range(at + changes.newLength - changes.length, at))],
    }),
  }, null, at, at)
  view.focus()
}

/**
 * Insert a snippet template (tabbable `${…}` placeholders) at the cursor, or in
 * the first slide for a cursor above it. A block of several lines gets its own
 * paragraph, and an annotation, which concerns the whole slide, its own line
 * under the title.
 */
export function insertSnippet(view: EditorView, template: string): void {
  const { state } = view
  if (state.readOnly)
    return
  if (ANNOTATION_RE.test(template)) {
    insertTemplate(view, annotationPlace(state), template)
  }
  else if (template.includes('\n')) {
    insertTemplate(view, blockPlace(state, state.selection.main), template)
  }
  else {
    const { from, to } = slideSpan(state, state.selection.main)
    templateSnippet(template)(view, null, from, to)
    view.focus()
  }
}

/** An `::Image` directive for an uploaded image at `at`, on its own paragraph, the caret after it. */
export function imageDirectiveInsertion(state: EditorState, at: number, src: string): TransactionSpec {
  const { from, to, lead, tail, indent } = blockPlace(state, { from: at, to: at })
  const image = `${lead}::Image{src="${src}" alt=""}\n${indent}::`
  const below = tail || '\n'
  const selection = { anchor: from + image.length + 1 }
  // Written from the end of the line above, the image leaves under it every caret
  // at the start of its line, that of another person too: the next word typed
  // there would else come right before the image and break it.
  if (from && from === state.doc.lineAt(from).from)
    return { changes: [{ from: from - 1, insert: `\n${image}${below.slice(1)}` }, { from, to }], selection }
  return { changes: { from, to, insert: image + below }, selection }
}

/**
 * Writes `slide` after the slide under the caret, or `headed`, the same under a
 * `##` heading, where `slide` would run on from another one: in a deck that its
 * headings cut, a `---` opens no slide under the title, nor a `#` after the
 * first one, and that first `#` takes the slides that a `---` opens below it.
 */
function insertSlide(view: EditorView, slide: string, headed: string): void {
  if (view.state.readOnly)
    return
  const { parser, pos, tail } = slideInsertPlace(view.state)
  const text = view.state.doc.toString()
  const opens = parser === 'separator'
    || splitSlides(`${text.slice(0, pos)}\n\n${slide}${tail}${text.slice(pos)}`, parser).length > splitSlides(text, parser).length
  insertTemplate(view, { from: pos, to: pos, lead: '\n\n', tail }, opens ? slide : headed)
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

/** Insert a whole-slide template after the slide under the caret. */
export function insertSlideTemplate(view: EditorView, template: string): void {
  insertSlide(view, template, template.replace(/^(?:---|#+)/, opening => opening === '---' ? '## ${}' : '##'))
}

/**
 * Insert a Markdown image, the caret in its address: in place of the selection,
 * which becomes its alternative text, or on its own paragraph with `placeholder`.
 */
export function insertImage(view: EditorView, placeholder: string): void {
  const { state } = view
  if (state.readOnly)
    return
  const { main } = state.selection
  const { from, to, lead, tail } = main.empty ? blockPlace(state, main) : { from: main.from, to: main.to, lead: '', tail: '' }
  const image = `${lead}![${state.sliceDoc(main.from, main.to) || placeholder}](${URL_START}`
  // A text right under the image would go on in its paragraph.
  const apart = main.empty && !tail && touchesBelow(state.doc, to) ? '\n' : tail
  view.dispatch({
    changes: { from, to, insert: `${image})${apart}` },
    selection: { anchor: from + image.length },
    scrollIntoView: true,
  })
  view.focus()
}

/** Start an empty slide after the one under the caret. */
export function insertSlideBreak(view: EditorView): void {
  insertSlide(view, '---\n\n${}', '## ${}')
}
