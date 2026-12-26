import type { EditorState, Extension, StateCommand, TransactionSpec } from '@codemirror/state'
import { Annotation, Prec, StateField } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { quotedYamlTexts, yamlHeads } from '@vignettes/core/deck'
import { frontmatterEnd, indentOf, inFrontmatter } from './editor-frontmatter'

/**
 * The typing gestures of the YAML of a deck, its frontmatter and the heads of
 * its blocks: Enter continues a list, and a quote typed in a value between the
 * same quotes stays in the value.
 */

/** The 1-based lines of the YAML that holds `line`: `line` alone while its closing `---` is missing. */
function yamlLines(state: EditorState, line: number): { first: number, last: number } | undefined {
  if (inFrontmatter(state, line)) {
    const end = frontmatterEnd(state)
    return end ? { first: 2, last: end - 1 } : { first: line, last: line }
  }
  const head = yamlHeads(state.doc.toString()).find(({ open, close = Infinity }) => open < line && line < close)
  return head && (head.close ? { first: head.open + 1, last: head.close - 1 } : { first: line, last: line })
}

const LIST_ITEM_RE = /^(\s*)-\s(.*)$/
const MAP_ITEM_RE = /^(\s*-\s+)[\w.:-]+:(?:\s|$)/

/** The indent of the key that holds the list written at `indent` above the 1-based `line`. */
function listKeyIndent(state: EditorState, line: number, indent: number): number {
  for (let n = line - 1; n > 1; n--) {
    const { text } = state.doc.line(n)
    if (text.trim() && indentOf(text) <= indent && !LIST_ITEM_RE.test(text))
      return indentOf(text)
  }
  return 0
}

/**
 * Enter in an item of a YAML list opens the next one, and on an empty item ends
 * the list, as in the Markdown of the slides. In an item that holds keys, the
 * next line starts under its first key.
 */
export const continueYamlList: StateCommand = ({ state, dispatch }) => {
  const { main, ranges } = state.selection
  const line = state.doc.lineAt(main.head)
  const [, indent = '', item = ''] = LIST_ITEM_RE.exec(line.text) ?? []
  const inItem = LIST_ITEM_RE.test(state.sliceDoc(line.from, main.head))
  if (state.readOnly || ranges.length > 1 || !main.empty || !inItem || !yamlLines(state, line.number))
    return false
  const keys = MAP_ITEM_RE.exec(line.text)
  const change = item.trim()
    ? { from: main.head, insert: `\n${keys ? ' '.repeat(keys[1]!.length) : `${indent}- `}` }
    : { from: line.from, to: line.to, insert: ' '.repeat(listKeyIndent(state, line.number, indent.length)) }
  dispatch(state.update({
    changes: change,
    selection: { anchor: change.from + change.insert.length },
    scrollIntoView: true,
    userEvent: 'input',
  }))
  return true
}

// The quote as YAML escapes it in a text between the same quotes.
const ESCAPED_QUOTES = { '"': '\\"', '\'': '\'\'' }
// An odd number of backslashes: the author escapes the next character.
const ESCAPING_RE = /(?<!\\)(?:\\\\)*\\$/

// Where the cursor stands right after the editor doubled an apostrophe: one typed
// there is the author's own second one. Any other edit or move of the cursor clears it.
const doubledApostrophe = Annotation.define<number | null>()
const doubledApostropheField = StateField.define<number | null>({
  create: () => null,
  update(place, transaction) {
    const doubled = transaction.annotation(doubledApostrophe)
    if (doubled !== undefined)
      return doubled
    return transaction.docChanged || transaction.selection ? null : place
  },
})

/**
 * The change for `quote` typed over `from`–`to` in a YAML text between the same
 * quotes, which it would end: escaped. A YAML that holds an error elsewhere is
 * read on the line alone. The second apostrophe of an author who doubles it
 * changes nothing: the first one wrote both.
 */
export function quoteInYamlValue(state: EditorState, from: number, to: number, quote: string): TransactionSpec | undefined {
  if (quote !== '"' && quote !== '\'')
    return undefined
  if (quote === '\'' && from === to && state.field(doubledApostropheField, false) === from)
    return { annotations: doubledApostrophe.of(null) }
  const line = state.doc.lineAt(from)
  const lines = yamlLines(state, line.number)
  if (!lines)
    return undefined
  const textsOf = (start: number, end: number) => quotedYamlTexts(state.sliceDoc(start, end))?.map(text => ({ quote: text.quote, from: start + text.from, to: start + text.to }))
  const texts = textsOf(state.doc.line(lines.first).from, state.doc.line(lines.last).to) ?? textsOf(line.from, line.to)
  const text = texts?.find(text => text.quote === quote && text.from <= from && to <= text.to)
  if (!text || (quote === '"' && ESCAPING_RE.test(state.sliceDoc(text.from, from))))
    return undefined
  const insert = ESCAPED_QUOTES[quote]
  const anchor = from + insert.length
  return { changes: { from, to, insert }, selection: { anchor }, userEvent: 'input.type', ...(quote === '\'' && { annotations: doubledApostrophe.of(anchor) }) }
}

/** The gestures, whose Enter goes before the one of Markdown: a head written in a list item is in that item for Markdown. */
export function yamlTyping(): Extension {
  return [
    doubledApostropheField,
    Prec.high(keymap.of([{ key: 'Enter', run: continueYamlList }])),
    EditorView.inputHandler.of((view, from, to, text) => {
      if (view.state.readOnly || view.state.selection.ranges.length > 1)
        return false
      const change = quoteInYamlValue(view.state, from, to, text)
      if (change)
        view.dispatch(change, { scrollIntoView: true })
      return Boolean(change)
    }),
  ]
}
