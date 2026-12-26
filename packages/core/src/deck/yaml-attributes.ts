/**
 * The attributes a block writes in YAML between two `---` lines right after its
 * opening line, read as remark-mdc reads them (`yaml`, then `flat.unflatten`):
 * a text stays the attribute `name`, any other value becomes the bound
 * attribute `:name` holding its JSON. A key written `:name` keeps its name, and
 * its value reaches the component as the HTML tree writes a property: a list
 * joined by spaces, `true` empty, `null` and `false` left out, an object as
 * `[object Object]`, which the render then refuses as a binding.
 */

import type { Alias, Document, Node, Pair } from 'yaml'
import type { OpenBlock } from './scan.ts'
import { unflatten } from 'flat'
import { isMap, isScalar, LineCounter, parseDocument, Scalar, visit } from 'yaml'
import { frontmatterLineCount } from './frontmatter.ts'
import { fromColumn, isYamlHeadEdge, walk } from './scan.ts'

/** A value of a key written `:name`, as the HTML tree of MDC writes it; undefined when it leaves the property out. */
function propertyText(value: unknown): string | undefined {
  if (value === null || value === false || value === undefined)
    return undefined
  if (value === true)
    return ''
  return Array.isArray(value) ? value.map(String).join(' ') : String(value)
}

/** How a value is written, which says whether it can be rewritten in place. */
export type YamlValueForm = 'plain' | 'single' | 'double' | 'block'

/** A place in the text of a deck: 1-based line, 0-based column, length. */
interface Place {
  line: number
  column: number
  length: number
}

export interface YamlAttribute extends Place {
  /** The attribute as remark-mdc gives it: `alt`, `:height`. */
  name: string
  /** The text, or the JSON of a value other than a text. */
  value: string
  /** Its value as written, when it holds on one line. */
  valuePlace?: Place
  /** `block` for a block scalar, a nested value, an empty value or a dotted key: none is rewritten in place. */
  form: YamlValueForm
}

export interface YamlHead {
  /** The block the head belongs to. */
  block: OpenBlock
  /** 1-based lines of its two `---` lines; `close` is undefined for a head left open. */
  open: number
  close?: number
  attributes: YamlAttribute[]
  /** The first error of the YAML, placed on its line. */
  error?: Place & { message: string }
}

const FORMS: Partial<Record<string, YamlValueForm>> = {
  [Scalar.PLAIN]: 'plain',
  [Scalar.QUOTE_SINGLE]: 'single',
  [Scalar.QUOTE_DOUBLE]: 'double',
}

// `checkDeck` and the editor read the heads of one text several times.
let lastRead: { raw: string, heads: readonly YamlHead[] } | undefined

/** The YAML heads of the blocks of a deck, outside the frontmatter and fenced code. */
export function yamlHeads(raw: string): readonly YamlHead[] {
  if (lastRead?.raw !== raw)
    lastRead = { raw, heads: readHeads(raw) }
  return lastRead.heads
}

function readHeads(raw: string): YamlHead[] {
  const heads: { block: OpenBlock, indent: number, open: number, close?: number, lines: string[] }[] = []
  let current: (typeof heads)[number] | undefined
  for (const { index, text, yaml, open } of walk(raw.split('\n'), frontmatterLineCount(raw))) {
    if (!yaml) {
      current = undefined
      continue
    }
    if (!current) {
      const block = open.at(-1)!
      current = { block, indent: block.column, open: index + 1, lines: [] }
      heads.push(current)
    }
    else if (isYamlHeadEdge(text, current.indent)) {
      current.close = index + 1
      current = undefined
    }
    else {
      current.lines.push(fromColumn(text, current.indent))
    }
  }
  // MDC gives a head left open no attribute.
  return heads.map(({ block, indent, open, close, lines }) => close === undefined
    ? { block, open, attributes: [] }
    : { block, open, close, ...readHead(lines, open + 1, indent) })
}

/** A text between quotes in a YAML source: its quote, and the 0-based offsets of what it holds. */
export interface QuotedYamlText {
  quote: '"' | '\''
  from: number
  to: number
}

const QUOTES: Partial<Record<string, QuotedYamlText['quote']>> = {
  [Scalar.QUOTE_DOUBLE]: '"',
  [Scalar.QUOTE_SINGLE]: '\'',
}

/** The keys and the values written between quotes in a YAML source; undefined when the source holds an error. */
export function quotedYamlTexts(source: string): QuotedYamlText[] | undefined {
  const document = parseDocument(source, { uniqueKeys: false })
  if (document.errors.length)
    return undefined
  const texts: QuotedYamlText[] = []
  visit(document, {
    Scalar: (_, { type, range }) => {
      const quote = QUOTES[type ?? '']
      if (quote && range)
        texts.push({ quote, from: range[0] + 1, to: range[1] - 1 })
    },
  })
  return texts
}

/** The first key that its map already writes. The same check of `yaml` (`uniqueKeys`) compares each key with all those before it. */
function repeatedKey(document: Document): Node | undefined {
  let repeated: Node | undefined
  visit(document, {
    Map: (_, map) => {
      const keys = new Set<unknown>()
      for (const { key } of map.items) {
        if (isScalar(key) && keys.size === keys.add(key.value).size) {
          repeated = key
          return visit.BREAK
        }
      }
    },
  })
  return repeated
}

/** The first alias (`*name`) of a document. */
function firstAlias(document: Document): Alias | undefined {
  let found: Alias | undefined
  visit(document, {
    Alias: (_, alias) => {
      found = alias
      return visit.BREAK
    },
  })
  return found
}

function readHead(lines: string[], firstLine: number, indent: number): Pick<YamlHead, 'attributes' | 'error'> {
  const text = lines.join('\n')
  const lineCounter = new LineCounter()
  const placeOf = (from: number, to: number): Place => {
    const { line, col } = lineCounter.linePos(from)
    return { line: firstLine + line - 1, column: indent + col - 1, length: Math.max(0, to - from) }
  }
  const onOneLine = (from: number, to: number) => !text.slice(from, to).includes('\n')
  if (!text.trim())
    return { attributes: [] }
  const document = parseDocument(text, { lineCounter, uniqueKeys: false })
  const fault = document.errors[0]
  if (fault) {
    const [from, to] = fault.pos
    return { attributes: [], error: { ...placeOf(from, Math.max(from + 1, onOneLine(from, to) ? to : from + 1)), message: fault.message } }
  }
  const repeated = repeatedKey(document)
  if (repeated?.range)
    return { attributes: [], error: { ...placeOf(repeated.range[0], repeated.range[1]), message: 'The head writes a key twice.' } }
  // A few aliases inside one another repeat a value without limit, so a deck writes none.
  const alias = firstAlias(document)
  if (alias?.range)
    return { attributes: [], error: { ...placeOf(alias.range[0], alias.range[1]), message: 'A deck writes no YAML alias.' } }
  const contents = document.contents
  if (!isMap(contents))
    return { attributes: [], error: { ...placeOf(0, lines[0]?.length ?? 0), message: 'The head holds no map of attributes.' } }

  let data: Record<string, unknown>
  try {
    data = unflatten<Record<string, unknown>, Record<string, unknown>>(document.toJSON() ?? {}, {})
  }
  catch (error) {
    return { attributes: [], error: { ...placeOf(0, 1), message: (error as Error).message } }
  }

  // The pair that places each attribute: the first whose key gives its name.
  const places = new Map<string, { pair: Pair<Node, Node | null>, dotted: boolean }>()
  for (const pair of contents.items as Pair<Node, Node | null>[]) {
    const key = isScalar(pair.key) ? String(pair.key.value) : ''
    const root = key.split('.')[0]!
    if (!places.has(root))
      places.set(root, { pair, dotted: root !== key })
  }

  const attributes: YamlAttribute[] = []
  for (const [key, value] of Object.entries(data)) {
    const bound = key.startsWith(':')
    const name = bound || typeof value === 'string' ? key : `:${key}`
    const placed = places.get(key)
    const keyRange = placed?.pair.key?.range ?? [0, 0, 0]
    const valueNode = placed?.pair.value
    const end = valueNode?.range ? valueNode.range[1] : keyRange[1]
    const place = placeOf(keyRange[0], onOneLine(keyRange[0], end) ? end : keyRange[1])
    let text: string | undefined
    try {
      text = bound ? propertyText(value) : typeof value === 'string' ? value : JSON.stringify(value)
    }
    catch (error) {
      // A value without a text, such as an object that writes its own `toString`: MDC throws too.
      return { attributes: [], error: { ...place, message: (error as Error).message } }
    }
    if (text === undefined)
      continue
    const scalar = isScalar(valueNode) ? valueNode : undefined
    const form = !placed?.dotted && scalar?.range && onOneLine(scalar.range[0], scalar.range[1]) ? FORMS[scalar.type ?? ''] ?? 'block' : 'block'
    attributes.push({
      name,
      value: text,
      ...place,
      ...(form !== 'block' && scalar?.range && { valuePlace: placeOf(scalar.range[0], scalar.range[1]) }),
      form,
    })
  }
  return { attributes }
}
