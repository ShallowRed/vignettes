import type { ComponentAttribute, DeckComponent } from './components.ts'
import type { BlockCode, CheckedBlock } from './extensions.ts'
import type { WrittenAttribute } from './scan.ts'
import { isValueless, readAttribute } from './attributes.ts'
import { attributeNamed, deckComponentNamed } from './components.ts'
import { frontmatterLineCount } from './frontmatter.ts'
import { writtenDirectives } from './mentions.ts'
import { FENCE_RE, fromColumn, walk } from './scan.ts'
import { yamlHeads } from './yaml-attributes.ts'

/**
 * The blocks of a deck as the checks of the extensions read them. A problem of
 * severity `error` refuses a publication, so a block that the render may read
 * otherwise is left out, or comes without its code.
 */

// The render decodes the character references and the escapes of these texts.
const ENCODED_RE = /[&\\]/

/**
 * Whether an HTML comment may stay open after the line, from its state before
 * it. Outside the blocks, the walk opens no block in a comment that starts its
 * line. One that opens after text, or in a list item, may hide the blocks that
 * follow it or not.
 */
function commentAfter(text: string, comment: boolean): boolean {
  const opening = text.lastIndexOf('<!--')
  if (opening !== -1 && !text.slice(0, opening).includes('`'))
    return !text.includes('-->', opening)
  return comment && !text.includes('-->')
}

/** The two spellings of an attribute that Vue gives to its prop: `marginLeft` and `margin-left`. */
function reachesProp(written: string, attribute: ComponentAttribute): boolean {
  const name = written.replace(/^:/, '')
  return name === attribute.name || name === attribute.name.replace(/\B[A-Z]/g, '-$&').toLowerCase()
}

/** The attributes as the component receives them; undefined when the render may give it others. */
function receivedAttributes(component: DeckComponent, written: readonly WrittenAttribute[], blockLine: number): CheckedBlock['attributes'] | undefined {
  const reached = new Set<string>()
  const received = new Map<string, { value: unknown, line: number, column: number, length: number }>()
  for (const { name, value, line = blockLine, column, length } of written) {
    const attribute = attributeNamed(component, name)
    if (!attribute)
      continue
    const reading = value === undefined ? { name, value: true } : readAttribute(component.name, name, value)
    if ('refused' in reading || !reachesProp(name, attribute) || reached.has(attribute.name))
      return undefined
    reached.add(attribute.name)
    if (isValueless(component.name, reading.name, reading.value))
      continue
    // MDC gives `{height="300"}` as a number, and reads every text that `Number` reads.
    const number = attribute.number && typeof reading.value === 'string' && !Number.isNaN(Number(reading.value))
    received.set(attribute.name, { value: number ? Number(reading.value) : reading.value, line, column, length })
  }
  return received
}

interface ReadBlock {
  component: DeckComponent
  line: number
  column: number
  length: number
  /** Its rank among the open blocks. */
  depth: number
  code?: (BlockCode & { indent: number })[]
}

/**
 * The closed blocks of the components named in `components`, outside HTML
 * comments. `code` is read for a block that holds fenced code alone: the render
 * may take the code of a comment, a slot or a nested component otherwise.
 */
function readBlocks(raw: string, components: ReadonlySet<string>): ReadBlock[] {
  const closed: ReadBlock[] = []
  const open: ReadBlock[] = []
  let comment = false
  for (const walked of walk(raw.split('\n'), frontmatterLineCount(raw))) {
    const { index, text, code, fence, yaml } = walked
    const innermost = walked.open.at(-1)
    const current = open.at(-1)
    const commented = comment
    if (!code && !yaml)
      comment = commentAfter(text, comment)
    if (current && walked.open.length <= current.depth) {
      // A line that closes an outer block too leaves this one without its own closing line.
      while (open.length && walked.open.length <= open.at(-1)!.depth) {
        const block = open.pop()!
        if (walked.open.length === block.depth)
          closed.push(block)
      }
      continue
    }
    if (current?.code && !yaml) {
      const fenced = current.code.at(-1)
      if (fence === 'open') {
        const content = fromColumn(text, current.column)
        const [marker, ticks] = FENCE_RE.exec(content) ?? []
        const info = content.slice(marker?.length)
        current.code.push({ language: /^[^\s{|[]*/.exec(info.trim())![0], text: '', line: index + 2, indent: current.column + (marker?.length ?? 0) - (ticks?.length ?? 0) })
        // Further than the fence of a block, MDC may read the code otherwise. Markdown ends a line at a carriage return.
        if (!marker || ENCODED_RE.test(info) || info.includes('\r'))
          current.code = undefined
      }
      else if (code && !fence) {
        fenced!.text += `${fromColumn(text, fenced!.indent)}\n`
        // MDC turns the tabs of a code block into spaces, and a carriage return may end a line there.
        if (/[\t\r]/.test(text))
          current.code = undefined
      }
      else if (!code && text.trim()) {
        current.code = undefined
      }
    }
    if (innermost?.line === index + 1 && !commented) {
      const component = deckComponentNamed(innermost.name)
      if (component && components.has(component.name))
        open.push({ component, line: innermost.line, column: innermost.column, length: innermost.length, depth: walked.open.length - 1, code: [] })
    }
  }
  return closed
}

/** The blocks of the components named in `components` that the core reads as the render does. */
export function checkedBlocks(raw: string, components: ReadonlySet<string>): CheckedBlock[] {
  const blocks = components.size ? readBlocks(raw, components) : []
  if (!blocks.length)
    return []
  const lines = raw.split('\n')
  const unreadHeads = new Set(yamlHeads(raw).filter(head => head.error).map(head => head.block.line))
  const directives = new Map([...writtenDirectives(raw)].map(directive => [`${directive.mention.line}:${directive.mention.column}`, directive]))
  return blocks.flatMap(({ component, line, column, length, code }) => {
    const directive = directives.get(`${line}:${column}`)
    const opening = lines[line - 1]!
    // Text after the attributes: MDC reads the line otherwise, or a `}` in a value cut them short.
    if (!directive || unreadHeads.has(line) || opening.includes('`') || ENCODED_RE.test(opening) || opening.slice(directive.mention.attributes?.to ?? column + length).trim())
      return []
    const attributes = receivedAttributes(component, [...directive.written, ...directive.overridden], line)
    return attributes ? [{ component: component.name, line, column, length, attributes, ...(code && { code: code.map(({ language, text, line }) => ({ language, text, line })) }) }] : []
  })
}
