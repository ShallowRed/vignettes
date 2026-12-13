import type { EditorState, TransactionSpec } from '@codemirror/state'
import type { AttributedDirective, ComponentAttribute } from '@vignettes/core/deck'
import { attributedDirective, attributeNamed, attributeSource, blocksAround, componentAttributeMentions, directiveMentions, MAX_INLINE_ATTRIBUTES, yamlHeads, yamlValueSource } from '@vignettes/core/deck'

/**
 * The attributes of the component under the cursor, read from and written to
 * its `{…}` block and its YAML head, for the properties panel of the toolbar.
 * The text stays the one source: a choice in the panel rewrites the block, or
 * the value in the head.
 */

export interface ComponentAtCursor {
  directive: AttributedDirective
  /** The name as written, with its colons: `:::Scheme`. */
  syntax: string
  /** 1-based line of the directive. */
  line: number
  /** Positions in the document: the end of the name, and the `{…}` block when it has one. */
  nameEnd: number
  block?: { from: number, to: number }
  /** The attributes written in the block, then in the head, in their order, with their 0-based column on their line. */
  written: WrittenEntry[]
  /** The YAML head of the block: where a new attribute goes, before its closing line, and the indent of its lines. */
  head?: { end: number, indent: string }
}

export interface WrittenEntry {
  name: string
  value?: string
  text: string
  column: number
  attribute?: ComponentAttribute
  /** 1-based line of an attribute of the head; undefined for one of the `{…}` block. */
  line?: number
  /** Positions in the document of a value of the head that can be rewritten in place. */
  valuePlace?: { from: number, to: number }
}

/** The directive written on the 1-based `line` that declares attributes, the one under `column` first. */
export function directiveAt(state: EditorState, line: number, column?: number): ComponentAtCursor | undefined {
  const { text, from } = state.doc.line(line)
  const raw = state.doc.toString()
  const found = directiveMentions(raw).flatMap((mention) => {
    const directive = mention.line === line ? attributedDirective(mention.name) : undefined
    return directive?.attributes ? [{ directive, mention }] : []
  })
  const chosen = found.find(({ mention }) => column !== undefined && column >= mention.column && column <= (mention.attributes?.to ?? mention.column + mention.length)) ?? found[0]
  if (!chosen)
    return undefined
  const { directive, mention } = chosen
  const block = mention.attributes
  const written: WrittenEntry[] = componentAttributeMentions(raw)
    .filter(attribute => attribute.line === line && block && attribute.column > block.from && attribute.column < block.to)
    .map(attribute => ({
      name: attribute.name,
      value: attribute.value,
      text: text.slice(attribute.column, attribute.column + attribute.length),
      column: attribute.column,
      attribute: attributeNamed(directive, attribute.name),
    }))
  const head = yamlHeads(raw).find(found => found.block.line === line && found.block.column === mention.column && found.close !== undefined)
  const at = (place: { line: number, column: number }) => state.doc.line(place.line).from + place.column
  for (const attribute of head?.attributes ?? []) {
    written.push({
      name: attribute.name,
      value: attribute.value,
      text: state.doc.line(attribute.line).text.slice(attribute.column, attribute.column + attribute.length),
      column: attribute.column,
      attribute: attributeNamed(directive, attribute.name),
      line: attribute.line,
      ...(attribute.valuePlace && { valuePlace: { from: at(attribute.valuePlace), to: at(attribute.valuePlace) + attribute.valuePlace.length } }),
    })
  }
  return {
    directive,
    syntax: `${mention.colons}${mention.name}`,
    line,
    nameEnd: from + mention.column + mention.length,
    block: block && { from: from + block.from, to: from + block.to },
    written,
    // A new attribute takes the indent of the keys the head writes already.
    ...(head?.close !== undefined && { head: { end: state.doc.line(head.close).from, indent: ' '.repeat(head.attributes[0]?.column ?? mention.column) } }),
  }
}

/**
 * The component under the cursor: written on its line, or the innermost block
 * around it. The layout panel sets the attributes of `:layout`.
 */
export function componentAt(state: EditorState): ComponentAtCursor | undefined {
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  const onLine = directiveAt(state, line.number, head - line.from)
  if (onLine && onLine.directive.name !== 'layout')
    return onLine
  const enclosing = blocksAround(state.doc.toString(), line.number)
  for (const block of enclosing.reverse()) {
    const found = directiveAt(state, block.line, block.column)
    if (found)
      return found
  }
  return undefined
}

/** The value the component reads for `attribute`: the written one, or its default. */
export function attributeValue(component: ComponentAtCursor, attribute: ComponentAttribute): string {
  const written = component.written.find(entry => entry.attribute === attribute)
  if (!written)
    return attribute.default ?? ''
  if (attribute.boolean)
    return written.value === undefined || !written.name.startsWith(':') ? 'true' : written.value
  return written.value ?? ''
}

const isNumber = (value: string) => value.trim() !== '' && Number.isFinite(Number(value))

/** The text of an attribute set to `value`, none when the value is the default or empty. */
function attributeText(attribute: ComponentAttribute, value: string): string | undefined {
  if (value === '' || value === (attribute.default ?? (attribute.boolean ? 'false' : undefined)))
    return undefined
  if (attribute.boolean)
    return value === 'true' ? attribute.name : `:${attribute.name}="false"`
  if (attribute.number && isNumber(value))
    return `:${attribute.name}="${Number(value)}"`
  return attributeSource(attribute.name, value)
}

/** The YAML value of an attribute set to `value`, none when the value is the default or empty. */
function headValue(attribute: ComponentAttribute, value: string): string | undefined {
  if (value === '' || value === (attribute.default ?? (attribute.boolean ? 'false' : undefined)))
    return undefined
  return yamlValue(attribute, value)
}

/** The YAML value of an attribute holding `value`. */
function yamlValue(attribute: ComponentAttribute, value: string): string {
  if (attribute.boolean)
    return String(value === 'true')
  return attribute.number && isNumber(value) ? String(Number(value)) : yamlValueSource(value)
}

/** Whether the panel can rewrite `attribute`: an object, or a value of the head written over several lines, is edited in the text. */
export function isEditable(component: ComponentAtCursor, attribute: ComponentAttribute): boolean {
  const inHead = component.written.find(entry => entry.attribute === attribute && entry.line !== undefined)
  return !attribute.object && (!inHead || Boolean(inHead.valuePlace))
}

/** The attributes of a component as the properties panel groups them. */
export interface AttributeGroups {
  /** The attributes the panel edits, in the order of the component. */
  editable: ComponentAttribute[]
  /** Those it shows unfolded: the required ones, the written ones and the `pinned` names. */
  shown: ComponentAttribute[]
  /** Those only the text changes. */
  inText: ComponentAttribute[]
}

/**
 * The attributes of the panel for `component`. `pinned` holds the names of
 * the attributes the panel changed, so that one stays in place while it is
 * emptied or set back to its default.
 */
export function attributeGroups(component: ComponentAtCursor, pinned: ReadonlySet<string> = new Set()): AttributeGroups {
  const attributes = component.directive.attributes ?? []
  const editable = attributes.filter(attribute => isEditable(component, attribute))
  const written = (attribute: ComponentAttribute) => component.written.some(entry => entry.attribute === attribute)
  return {
    editable,
    shown: editable.filter(attribute => attribute.required || written(attribute) || pinned.has(attribute.name)),
    inText: attributes.filter(attribute => !editable.includes(attribute)),
  }
}

/**
 * The change that sets `attribute` of the component under the cursor to
 * `value`: in the head when the head writes it, or when the block has a head
 * and its `{…}` block does not write it; else in the `{…}` block.
 */
export function attributeChange(state: EditorState, attribute: ComponentAttribute, value: string): TransactionSpec {
  const component = componentAt(state)
  if (!component || !isEditable(component, attribute))
    return {}
  const inHead = component.written.find(entry => entry.attribute === attribute && entry.line !== undefined)
  const braces = component.written.filter(entry => entry.line === undefined)
  if (inHead) {
    const replacement = headValue(attribute, value)
    if (replacement !== undefined)
      return { changes: { ...inHead.valuePlace!, insert: replacement } }
    const line = state.doc.line(inHead.line!)
    return { changes: { from: line.from, to: Math.min(line.to + 1, state.doc.length), insert: '' } }
  }
  if (component.head && !braces.some(entry => entry.attribute === attribute)) {
    const replacement = headValue(attribute, value)
    return replacement === undefined ? {} : { changes: { from: component.head.end, insert: `${component.head.indent}${attribute.name}: ${replacement}\n` } }
  }
  const replacement = attributeText(attribute, value)
  const parts = braces.flatMap(entry => entry.attribute === attribute ? (replacement ? [replacement] : []) : [entry.text])
  if (replacement && !braces.some(entry => entry.attribute === attribute))
    parts.push(replacement)
  const head = braces.length <= MAX_INLINE_ATTRIBUTES && parts.length > MAX_INLINE_ATTRIBUTES && component.syntax.startsWith('::') && !component.head && headLines(component, braces, attribute, value)
  if (head) {
    const line = state.doc.line(component.line)
    const indent = ' '.repeat(component.nameEnd - line.from - component.syntax.length)
    const lines = ['---', ...head, '---'].map(text => `\n${indent}${text}`).join('')
    return { changes: [{ ...component.block!, insert: '' }, { from: line.to, insert: lines }] }
  }
  const insert = parts.length ? `{${parts.join(' ')}}` : ''
  const range = component.block ?? { from: component.nameEnd, to: component.nameEnd }
  return { changes: { ...range, insert } }
}

/**
 * The lines of a YAML head that writes the attributes of `braces`, with
 * `attribute` set to `value` and the others at their written value; none
 * when the braces write an attribute the component does not declare, an
 * object or a binding, which stay in the text.
 */
function headLines(component: ComponentAtCursor, braces: WrittenEntry[], attribute: ComponentAttribute, value: string): string[] | undefined {
  const lines: string[] = []
  for (const entry of braces) {
    if (!entry.attribute || entry.attribute.object || entry.value?.includes('{{'))
      return undefined
    const written = entry.attribute === attribute ? headValue(attribute, value) : yamlValue(entry.attribute, attributeValue(component, entry.attribute))
    if (written !== undefined)
      lines.push(`${entry.attribute.name}: ${written}`)
  }
  const added = braces.some(entry => entry.attribute === attribute) ? undefined : headValue(attribute, value)
  return added === undefined ? lines : [...lines, `${attribute.name}: ${added}`]
}
