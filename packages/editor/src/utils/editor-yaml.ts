import type { EditorState, Extension, StateCommand, TransactionSpec } from '@codemirror/state'
import { Prec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { yamlHeads } from '@vignettes/core/deck'
import { indentOf, inFrontmatter } from './editor-frontmatter'

/**
 * The typing gestures of the YAML of a deck, its frontmatter and the heads of
 * its blocks: Enter continues a list, and a quote typed in a value between the
 * same quotes stays in the value.
 */

function inYaml(state: EditorState, line: number): boolean {
  return inFrontmatter(state, line)
    || yamlHeads(state.doc.toString()).some(({ open, close = Infinity }) => open < line && line < close)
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
  if (state.readOnly || ranges.length > 1 || !main.empty || !inItem || !inYaml(state, line.number))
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

// A line that writes one value between quotes, whole: `label: "Button"`, `- 'Button'`, and the quote as YAML escapes it there.
const QUOTED_VALUES = new Map([
  ['"', { line: /^(\s*(?:-\s+)?(?:[\w.:-]+:\s+)?")((?:[^"\\]|\\.)*)"\s*$/, escaped: '\\"' }],
  ['\'', { line: /^(\s*(?:-\s+)?(?:[\w.:-]+:\s+)?')((?:[^']|'')*)'\s*$/, escaped: '\'\'' }],
])
// An odd number of backslashes: the author escapes the next character.
const ESCAPING_RE = /(?<!\\)(?:\\\\)*\\$/

/** The change for `quote` typed over `from`–`to` in a YAML value between the same quotes, which it would end: escaped. */
export function quoteInYamlValue(state: EditorState, from: number, to: number, quote: string): TransactionSpec | undefined {
  const quoted = QUOTED_VALUES.get(quote)
  const line = state.doc.lineAt(from)
  const [, opening = '', value = ''] = quoted?.line.exec(line.text) ?? []
  const start = line.from + opening.length
  if (!quoted || !opening || from < start || to > start + value.length || !inYaml(state, line.number))
    return undefined
  if (quote === '"' && ESCAPING_RE.test(value.slice(0, from - start)))
    return undefined
  return { changes: { from, to, insert: quoted.escaped }, selection: { anchor: from + quoted.escaped.length }, userEvent: 'input.type' }
}

/** The gestures, whose Enter goes before the one of Markdown: a head written in a list item is in that item for Markdown. */
export function yamlTyping(): Extension {
  return [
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
