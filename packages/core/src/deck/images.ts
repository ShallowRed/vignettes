import type { ImageType } from '../media.ts'
import type { LocalImageFact } from './check.ts'
import type { ValueMention } from './mentions.ts'
import { IMAGE_EXTENSIONS, isMediaName, mediaName } from '../media.ts'
import { attributeKey, urlKindOf } from './attributes.ts'
import { componentKey, deckComponentNamed } from './components.ts'
import { frontmatterKeyLines, frontmatterLineCount, splitFrontmatter } from './frontmatter.ts'
import { inferMediaType, LEGACY_COMPONENTS, legacyComponentName, modernLayoutAttributes } from './layout.ts'
import { valueMentions, valuePlace } from './mentions.ts'
import { parserIdFor } from './parser.ts'
import { ATX_RE, BLOCK_CLOSE_RE, COMPONENT_LINE_RE, LINK_DEFINITION_RE, linkDefinitionLines, outsideComments, proseLines, walk } from './scan.ts'
import { FRONTMATTER_IMAGE_PATHS } from './schema.ts'
import { slideIndexAt, splitSlides } from './split.ts'
import { isDeckUrl, parsedForm, SITE_PATH_PREFIXES } from './urls.ts'

/**
 * The addresses of the images a deck writes, read from its text with their
 * place, for the command line: it checks the local images, uploads them and
 * writes their uploaded name at the place of each address.
 */

/** The class of an image address: a file beside the deck, an upload of the studio, a file of the site, an address of another site, a `data:` URL, or anything else. */
export type ImageSourceClass
  = | {
    kind: 'local'
    /** The path of the file, relative to the deck, decoded, without its query or fragment. */
    path: string
    /** The query or the fragment the address keeps after the path: `?v=2`, `#star`, or an empty text. */
    suffix: string
  }
  | { kind: 'uploaded' | 'site' | 'remote' | 'data' | 'other' }

const SCHEME_RE = /^[a-z][a-z\d+.-]*:/i
const ROOT_FILE_RE = /^\/[^/][^./]*\.[^/]+$/

/** The class of an image address, as `parsedForm` reads it, cut at its first `?` or `#` (see the contract of the command line). */
export function classifyImageSource(value: string): ImageSourceClass {
  const url = parsedForm(value)
  if (/^https?:/i.test(url))
    return { kind: 'remote' }
  if (/^data:image\//i.test(url))
    return isDeckUrl(url, 'image') ? { kind: 'data' } : { kind: 'other' }
  const cut = url.search(/[?#]/)
  const path = cut === -1 ? url : url.slice(0, cut)
  if (!path || path.includes('\\'))
    return { kind: 'other' }
  if (path.startsWith('/media/') && isMediaName(path.slice('/media/'.length)))
    return { kind: 'uploaded' }
  if (path.startsWith('/')) {
    const first = path.split('/')[1]!
    return !path.startsWith('//') && (SITE_PATH_PREFIXES.includes(first) || ROOT_FILE_RE.test(path)) ? { kind: 'site' } : { kind: 'other' }
  }
  if (SCHEME_RE.test(path))
    return { kind: 'other' }
  try {
    return { kind: 'local', path: decodeURIComponent(path), suffix: cut === -1 ? '' : url.slice(cut) }
  }
  catch {
    return { kind: 'other' }
  }
}

/** A place in the text of a deck: 1-based line, 0-based column, length. */
export interface TextPlace {
  line: number
  column: number
  length: number
}

/** An image address a deck writes, with its class and its place. */
export interface ImageSource extends TextPlace {
  /** The address as the deck gives it to the image. */
  value: string
  source: ImageSourceClass
  /** The path of the key of the front matter that holds it (`['brand', 'operator']`), undefined in the body. */
  key?: readonly string[]
  /**
   * False when the place is not that of the address as written, for a value of
   * the front matter written otherwise than on the line of its key, in block
   * style, or a value of an attribute written with an escape or, in the YAML
   * head of a block, as a block scalar: the place is then
   * that of its key or of its attribute, and the address cannot be replaced.
   * False too for the `src` of an HTML `<img>` or the destination of a reference
   * definition that holds a character reference, which HTML and markdown
   * decode: the place is that of the value as written.
   */
  placed: boolean
  /** For the destination of a reference definition, the line of the first image that uses it. */
  usedAt?: number
  /** True for an address in an HTML comment, or that images in comments alone use: the deck does not show it. */
  commented?: true
}

/** A relative path of an image written in a deck, with its place. */
export interface ImagePath extends TextPlace {
  value: string
}

const LAYOUT_TAG = 'layout'

/** The media type that the `src` of a block reads as, from the `:layout` attributes the block gives. */
function layoutMediaType(attributes: Readonly<Record<string, unknown>>): 'image' | 'iframe' | undefined {
  return typeof attributes.src === 'string'
    ? inferMediaType(attributes.src, typeof attributes.type === 'string' ? attributes.type : undefined)
    : undefined
}

/**
 * The `:layout` attributes a block gives its media: those of `:layout`, those
 * a component of the earlier format translates (`LEGACY_COMPONENTS`), and
 * those a component sends to `src` and `type` by its `layout` key.
 * A component that writes an attribute its `references` names draws a frame.
 * Undefined for a block that draws no media from a `src`.
 */
function blockMedia(tag: string, written: readonly ValueMention[]): { src: ValueMention, type: 'image' | 'iframe' | undefined } | undefined {
  const values = Object.fromEntries(written.map(mention => [mention.name, mention.value]))
  const legacy = legacyComponentName(tag)
  if (componentKey(tag) === LAYOUT_TAG || legacy) {
    const src = written.findLast(mention => mention.name === 'src')
    const attributes = legacy ? LEGACY_COMPONENTS[legacy](values) : modernLayoutAttributes(values)
    return src && { src, type: layoutMediaType(attributes) }
  }
  const spec = deckComponentNamed(tag)?.layout
  if (!spec)
    return undefined
  const layoutName = (mention: ValueMention) => Object.entries(spec.attributes).find(([from]) => attributeKey(from) === attributeKey(mention.name))?.[1]
  const sent = (name: string) => written.filter(mention => layoutName(mention) === name)
  const src = sent('src').at(-1)
  if (!src)
    return undefined
  const references = Object.keys(spec.references ?? {}).map(attributeKey)
  const referenced = written.some(mention => references.includes(attributeKey(mention.name)))
  if (referenced || Object.values(spec.attributes).includes('type')) {
    const attributes = { src: src.value, type: sent('type').at(-1)?.value ?? (referenced ? 'iframe' : undefined) }
    return { src, type: layoutMediaType(attributes) }
  }
  return { src, type: spec.type ?? inferMediaType(src.value) }
}

/** The place of an attribute's value as written: in the `{…}` block, or in the YAML head of its block. */
function writtenPlace(lines: readonly string[], mention: ValueMention): TextPlace | undefined {
  return mention.head ? mention.head.written : valuePlace(lines, mention)
}

/** The values of a deck grouped by their `{…}` block, and the addresses of its links alone. */
function groupedValues(raw: string): ValueMention[][] {
  const groups = new Map<number | ValueMention, ValueMention[]>()
  for (const mention of valueMentions(raw)) {
    // A bound attribute holds a JSON value, which the deck reads apart.
    if (/^(?::|v-bind:)/.test(mention.name))
      continue
    const group = mention.block ?? mention
    const values = groups.get(group)
    if (values)
      values.push(mention)
    else
      groups.set(group, [mention])
  }
  return [...groups.values()]
}

/** The values of the front matter that take the address of an image, at the places `FRONTMATTER_IMAGE_PATHS` names. */
function frontmatterImages(data: Record<string, unknown>): Array<{ path: string[], value: string }> {
  return FRONTMATTER_IMAGE_PATHS.flatMap(([key, name]) => {
    const object = data[key]
    if (!object || typeof object !== 'object')
      return []
    const entries = name === '*' ? Object.entries(object) : [[name, (object as Record<string, unknown>)[name]] as const]
    return entries.flatMap(([entry, value]) => typeof value === 'string' ? [{ path: [key, entry], value }] : [])
  })
}

/**
 * The place of `value` on the line of its key: written in block style, without
 * quotes, between single quotes without `''`, or between double quotes without
 * a backslash, before an optional comment.
 */
function frontmatterValuePlace(lines: string[], key: { line: number, column: number, length: number }, value: string): TextPlace | undefined {
  const text = lines[key.line - 1]!.replace(/\r$/, '')
  const colon = /^\s*:[ \t]*/.exec(text.slice(key.column + key.length))
  if (!colon)
    return undefined
  const from = key.column + key.length + colon[0].length
  const written = text.slice(from).replace(/[ \t]+#.*$/, '').trimEnd()
  if (written === value && !/^['"]/.test(value))
    return { line: key.line, column: from, length: value.length }
  if ((written === `'${value}'` && !value.includes('\'')) || (written === `"${value}"` && !written.includes('\\')))
    return { line: key.line, column: from + 1, length: value.length }
  return undefined
}

function frontmatterSources(raw: string): ImageSource[] {
  const { data, yamlError } = splitFrontmatter(raw)
  if (yamlError)
    return []
  const lines = raw.split('\n')
  const keys = frontmatterKeyLines(raw)
  return frontmatterImages(data).map(({ path, value }) => {
    const key = keys.find(candidate => candidate.path.join('.') === path.join('.'))
    const place = key && frontmatterValuePlace(lines, key, value)
    const fallback = key ?? keys.find(candidate => candidate.path.join('.') === path[0]) ?? { line: 1, column: 0, length: 3 }
    const { line, column, length } = place ?? fallback
    return { value, source: classifyImageSource(value), key: path, line, column, length, placed: Boolean(place) }
  })
}

// An attribute of an HTML start tag, read from just after the tag name or the
// previous attribute: its name, then its value between double quotes, between
// single quotes or unquoted.
const HTML_ATTRIBUTE_RE = /\s+([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y
const IMG_START_RE = /<img(?=[\s/>])/gi
const CHARACTER_REFERENCE_RE = /&[#\w]+;/

/**
 * The `src` of each `<img>` element of the lines of prose, names read without
 * case as HTML reads them: the first `src` attribute of the tag, when its
 * value is written between quotes. A value that holds a character reference, which HTML decodes,
 * is not placed.
 */
function htmlImageSources(raw: string): ImageSource[] {
  const sources: ImageSource[] = []
  for (const { line, prose } of proseLines(raw)) {
    // Where the attributes read so far end: a `<img` before it is an attribute of the tag around it.
    let end = 0
    for (const start of prose.matchAll(IMG_START_RE)) {
      if (start.index < end)
        continue
      HTML_ATTRIBUTE_RE.lastIndex = start.index + start[0].length
      for (let attribute = HTML_ATTRIBUTE_RE.exec(prose); attribute; attribute = HTML_ATTRIBUTE_RE.exec(prose)) {
        end = HTML_ATTRIBUTE_RE.lastIndex
        if (attribute[1]!.toLowerCase() !== 'src')
          continue
        const value = attribute[2] ?? attribute[3]
        if (value !== undefined) {
          const column = attribute.index + attribute[0].length - 1 - value.length
          sources.push({ value, source: classifyImageSource(value), line, column, length: value.length, placed: !CHARACTER_REFERENCE_RE.test(value) })
        }
        break
      }
    }
  }
  return sources
}

// An image written by reference: `![text][label]`, `![label][]`, or `![label]`
// that no `(` or `[` follows.
const IMAGE_REFERENCE_RE = /\\.|!\[((?:[^[\]\\]|\\.)*)\](?:\[((?:[^[\]\\]|\\.)*)\]|(?![([]))/g
const DEFINITION_DESTINATION_RE = /^( {0,3}\[([^\]]+)\]:[ \t]*)(?:<([^<>]+)>|(\S+))/

/** The label of a reference definition, and its destination with its column, between angle brackets or not. */
function definitionDestination(text: string): { label: string, value: string, column: number } | undefined {
  const definition = DEFINITION_DESTINATION_RE.exec(text)
  if (!definition)
    return undefined
  const angled = definition[3] !== undefined
  return { label: definition[2]!, value: angled ? definition[3]! : definition[4]!, column: definition[1]!.length + (angled ? 1 : 0) }
}

/** A label as markdown compares it, as `normalizeIdentifier` of micromark writes it. */
function referenceLabel(label: string): string {
  return label.replace(/[\t\n\r ]+/g, ' ').replace(/^ | $/g, '').toLowerCase().toUpperCase()
}

/**
 * The destinations of the reference definitions that an image by reference
 * uses, read from the body. A heading deck adds each definition to every
 * slide. A separator deck parses each slide alone, where a definition outside
 * the blocks of components serves the images of its slide when it opens a
 * block: at the start of the slide, or after a blank line, a definition that
 * opens a block, an ATX heading, an annotation, a closing `::` or a closing
 * fence. A destination that holds a character reference is not placed.
 */
function imageDefinitionSources(raw: string): ImageSource[] {
  const lines = raw.split('\n')
  const parser = parserIdFor(splitFrontmatter(raw).data)
  const slides = parser === 'separator' ? splitSlides(raw, parser) : []
  const slideOf = (line: number) => slideIndexAt(slides, line)
  const uses: { label: string, line: number, column: number }[] = []
  for (const { line, prose } of proseLines(raw)) {
    for (const match of prose.matchAll(IMAGE_REFERENCE_RE)) {
      // An escaped character is read apart, so that no image starts at an escaped bracket.
      if (match[1] !== undefined)
        uses.push({ label: `${slideOf(line)} ${referenceLabel(match[2] || match[1])}`, line, column: match.index })
    }
  }
  // The line of the first image that uses each label, one outside the comments first.
  const labels = new Map<string, { line: number, commented?: true }>()
  for (const { label, line } of outsideComments(raw, uses)) {
    if (!labels.has(label))
      labels.set(label, { line })
  }
  for (const { label, line } of uses) {
    if (!labels.has(label))
      labels.set(label, { line, commented: true })
  }
  const frontmatter = frontmatterLineCount(raw)
  const walked = [...walk(lines, frontmatter)]
  const at = (line: number) => walked[line - 1 - frontmatter]
  const opening = new Set<number>()
  const opensBlock = (line: number) => {
    const slide = slides[slideOf(line)]
    if (!slide || line === slide.startLine)
      return true
    const previous = lines[line - 2]!.replace(/\r$/, '')
    return opening.has(line - 1) || !previous.trim() || ATX_RE.test(previous) || COMPONENT_LINE_RE.test(previous) || BLOCK_CLOSE_RE.test(previous) || Boolean(at(line - 1)?.code)
  }
  const sources: ImageSource[] = []
  for (const { line, text } of linkDefinitionLines(raw)) {
    if (line <= frontmatter)
      continue
    if (parser === 'separator') {
      if (at(line)?.nested || !opensBlock(line))
        continue
      opening.add(line)
    }
    const definition = definitionDestination(text)
    const use = definition && labels.get(`${slideOf(line)} ${referenceLabel(definition.label)}`)
    if (!definition || !use)
      continue
    const { value, column } = definition
    sources.push({ value, source: classifyImageSource(value), line, column, length: value.length, placed: !CHARACTER_REFERENCE_RE.test(value), usedAt: use.line, ...(use.commented && { commented: true }) })
  }
  return sources
}

/**
 * The image addresses a deck writes, in the body then in the front matter: the
 * attributes that the key `images` of a component or an annotation names, the
 * `src` of a markdown image, the `src` of a media that `inferMediaType` reads
 * as an image (`:layout`, the components of the earlier format, and each block
 * of a component whose key `layout` sends an attribute to `src`, wherever the
 * block is written), the `src` of an HTML `<img>` element, the destination of
 * a reference definition that an image by reference uses, and `brand.operator`
 * and the values of `backgrounds`.
 */
export function deckImageSources(raw: string): ImageSource[] {
  const lines = raw.split('\n')
  const sources: ImageSource[] = []
  const seen = new Set<string>()
  const add = (mention: ValueMention) => {
    const at = `${mention.line}:${mention.column}`
    if (seen.has(at))
      return
    seen.add(at)
    const place = mention.block === undefined ? mention : writtenPlace(lines, mention)
    const { line, column, length } = place ?? mention
    sources.push({ value: mention.value, source: classifyImageSource(mention.value), line, column, length, placed: Boolean(place) })
  }
  for (const group of groupedValues(raw)) {
    for (const mention of group) {
      if (urlKindOf(mention.tag, mention.name) === 'image')
        add(mention)
    }
    const media = blockMedia(group[0]!.tag, group)
    if (media?.type === 'image')
      add(media.src)
  }
  const markdown = [...frontmatterSources(raw), ...sources, ...imageDefinitionSources(raw)]
  const html = htmlImageSources(raw)
  const shown = new Set([...outsideComments(raw, markdown), ...outsideComments(raw, html, { html: true })])
  return [...markdown, ...html]
    .map(source => shown.has(source) ? source : { ...source, commented: true as const })
    .sort((a, b) => a.line - b.line || a.column - b.column)
}

/**
 * The number of the first slide that shows each uploaded image, by the name of
 * the image, or 0 for an image that the front matter alone names.
 */
export function uploadedImageSlides(raw: string): Map<string, number> {
  const slides = splitSlides(raw, parserIdFor(splitFrontmatter(raw).data))
  const first = new Map<string, number>()
  for (const { value, source, line, usedAt } of deckImageSources(raw)) {
    const slide = slideIndexAt(slides, usedAt ?? line) + 1
    if (source.kind !== 'uploaded')
      continue
    const name = parsedForm(value).slice('/media/'.length).replace(/[?#].*$/, '')
    const known = first.get(name)
    first.set(name, known && slide ? Math.min(known, slide) : known || slide)
  }
  return first
}

const HTML_TAG_RE = /<[a-z][\w-]*\s/gi
const SRC_VALUE_RE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi

/** The first `src="…"` that each HTML tag of a line writes before its `>`, with the column of its value, in one pass over the line. */
function htmlSources(prose: string): { value: string, column: number }[] {
  const sources: { value: string, column: number }[] = []
  const values = prose.matchAll(SRC_VALUE_RE)
  let src = values.next()
  let read = 0
  let close = -1
  for (const tag of prose.matchAll(HTML_TAG_RE)) {
    const from = tag.index + tag[0].length
    if (tag.index < read)
      continue
    while (!src.done && src.value.index < from)
      src = values.next()
    if (src.done)
      break
    if (close < from)
      close = prose.indexOf('>', from)
    if (close === -1)
      close = prose.length
    if (src.value.index > close)
      continue
    read = src.value.index + src.value[0].length
    const value = src.value[1] ?? src.value[2]!
    sources.push({ value, column: read - 1 - value.length })
  }
  return sources
}

/**
 * The relative paths of images that `deckImageSources` does not read, which
 * the command line leaves as written: the `src="…"` of an HTML element other
 * than `<img>` or an attribute such as `data-src`, the destination of a
 * markdown reference definition that no image by reference uses, and the
 * `src` of a media that `inferMediaType` reads as a page.
 */
export function unreadImagePaths(raw: string): ImagePath[] {
  const paths: ImagePath[] = []
  const local = (value: string) => classifyImageSource(value).kind === 'local'
  const read = new Set([...htmlImageSources(raw), ...imageDefinitionSources(raw)].map(source => `${source.line}:${source.column}`))
  for (const { line, prose } of proseLines(raw)) {
    for (const { value, column } of htmlSources(prose)) {
      if (local(value) && !read.has(`${line}:${column}`))
        paths.push({ value, line, column, length: value.length })
    }
    const definition = LINK_DEFINITION_RE.test(prose) ? definitionDestination(prose) : undefined
    if (definition && local(definition.value) && !read.has(`${line}:${definition.column}`))
      paths.push({ value: definition.value, line, column: definition.column, length: definition.value.length })
  }
  const lines = raw.split('\n')
  for (const group of groupedValues(raw)) {
    const media = blockMedia(group[0]!.tag, group)
    if (media?.type === 'iframe' && local(media.src.value)) {
      const place = writtenPlace(lines, media.src) ?? media.src
      paths.push({ value: media.src.value, line: place.line, column: place.column, length: place.length })
    }
  }
  return paths.sort((a, b) => a.line - b.line || a.column - b.column)
}

const PATH_RUN_RE = /[^\s"'()<>[\]{}=,`?#]*(?:[?#][^\s"'()<>[\]{},`]*)?/g
const IMAGE_PATH_RE = new RegExp(`\\.(?:${IMAGE_EXTENSIONS.join('|')})(?:[?#].*)?$`, 'i')

/**
 * The relative paths of images left in a text, read apart from
 * `deckImageSources`, on the lines of prose and of the front matter: each run
 * of characters without a space, a quote, a bracket, a brace, `=`, `,` or a
 * backquote, `=` admitted after a `?` or a `#`, that ends with the extension
 * of an accepted type, with or without a query or a fragment, and that
 * `classifyImageSource` reads as local.
 */
export function leftImagePaths(text: string): ImagePath[] {
  const lines = text.split('\n')
  const frontmatter = lines.slice(1, Math.max(frontmatterLineCount(text) - 1, 0)).map((prose, index) => ({ line: index + 2, prose }))
  const paths: ImagePath[] = []
  for (const { line, prose } of [...frontmatter, ...proseLines(text)]) {
    for (const { 0: token, index: column } of prose.replace(/\r$/, '').matchAll(PATH_RUN_RE)) {
      if (token && IMAGE_PATH_RE.test(token) && classifyImageSource(token).kind === 'local')
        paths.push({ value: token, line, column, length: token.length })
    }
  }
  return paths
}

/** A text with each local image address replaced by its uploaded name, and the sources it could not replace. */
export interface ReplacedImageSources {
  text: string
  /** The local sources that are not placed, or whose front matter reads otherwise once replaced. */
  unplaced: ImageSource[]
  /** The places in `text` of the local sources it keeps as written. */
  left: TextPlace[]
}

function setIn(data: Record<string, unknown>, path: readonly string[], value: string): void {
  let target = data
  for (const key of path.slice(0, -1))
    target = target[key] as Record<string, unknown>
  target[path.at(-1)!] = value
}

/**
 * The text of a deck where each local image source is replaced at its place by
 * `/media/<name>`, the name `names` gives its path, with the query or the
 * fragment it keeps: `./icons.svg#star` becomes `/media/<name>#star`. The rest
 * of the text stays as written. The front matter of the text is read again and
 * compared to that of `raw` with the same values replaced: a difference
 * returns the local sources of the front matter as unplaced. `left` gives the
 * place in the text of each local source left as written.
 */
export function withImageSources(raw: string, names: ReadonlyMap<string, string>): ReplacedImageSources {
  const sources = deckImageSources(raw).filter(source => source.source.kind === 'local')
  const unplaced = sources.filter(source => !source.placed)
  const replaced = sources.flatMap(({ source: read, ...source }) => {
    const name = read.kind === 'local' && source.placed ? names.get(read.path) : undefined
    return name && read.kind === 'local' ? [{ source: { ...source, source: read }, value: `/media/${name}${read.suffix}` }] : []
  })
  const isReplaced = (source: ImageSource) => replaced.some(other => other.source.line === source.line && other.source.column === source.column)
  const shift = ({ line, column }: TextPlace) => replaced
    .filter(other => other.source.line === line && other.source.column < column)
    .reduce((sum, other) => sum + other.value.length - other.source.length, 0)
  const left = sources.filter(source => !isReplaced(source)).map(({ line, column, length }) => ({ line, column: column + shift({ line, column, length }), length }))
  const { text, frontmatterKept } = replaceAt(raw, replaced)
  if (!frontmatterKept)
    return { text, unplaced: [...unplaced, ...replaced.filter(({ source }) => source.key).map(({ source }) => ({ ...source, placed: false }))], left }
  return { text, unplaced, left }
}

/** What a reader of a deck found at the path of a local image: a fact of `checkDeckFiles`, with the bytes of an image it read. */
export type LocalImageRead = Exclude<LocalImageFact, { state: 'read' }> | { state: 'read', bytes: number, type?: ImageType, data?: Uint8Array }

/** A local image that an instance accepts, with the name it is uploaded under. */
export interface LocalImage {
  /** Its path as the deck writes it, decoded. */
  path: string
  data: Uint8Array
  type: ImageType
  name: string
}

/** The local images of a deck, the text an instance receives, and the facts its check reads. */
export interface LocalImages extends ReplacedImageSources {
  images: LocalImage[]
  /** What the reader found for each local source of the text, by its path, for `checkDeckFiles`. */
  facts: Map<string, LocalImageFact>
}

/**
 * Reads each local image source of a deck once, by its path, through `read`:
 * a folder for the command line, the entries of an archive. Each image read
 * with an accepted type takes its uploaded name, and the text replaces its
 * sources by `/media/<name>` (`withImageSources`).
 */
export async function withLocalImages(raw: string, read: (path: string) => Promise<LocalImageRead>): Promise<LocalImages> {
  const facts = new Map<string, LocalImageFact>()
  const images: LocalImage[] = []
  for (const { source } of deckImageSources(raw)) {
    if (source.kind !== 'local' || facts.has(source.path))
      continue
    const found = await read(source.path)
    facts.set(source.path, found.state === 'read' ? { state: 'read', bytes: found.bytes, ...(found.type && { type: found.type }) } : found)
    if (found.state === 'read' && found.type && found.data)
      images.push({ path: source.path, data: found.data, type: found.type, name: await mediaName(found.data, found.type) })
  }
  return { images, facts, ...withImageSources(raw, new Map(images.map(image => [image.path, image.name]))) }
}

/**
 * Writes each value at the place of its source, from the end of the text, and
 * says whether the front matter, read again, holds the values written where
 * their keys are.
 */
function replaceAt(raw: string, replaced: readonly { source: ImageSource, value: string }[]): { text: string, frontmatterKept: boolean } {
  const lines = raw.split('\n')
  for (const { source, value } of [...replaced].sort((a, b) => b.source.line - a.source.line || b.source.column - a.source.column)) {
    const text = lines[source.line - 1]!
    lines[source.line - 1] = text.slice(0, source.column) + value + text.slice(source.column + source.length)
  }
  const text = lines.join('\n')
  const inFrontmatter = replaced.filter(({ source }) => source.key)
  if (!inFrontmatter.length)
    return { text, frontmatterKept: true }
  const expected = structuredClone(splitFrontmatter(raw).data)
  for (const { source, value } of inFrontmatter)
    setIn(expected, source.key!, value)
  return { text, frontmatterKept: JSON.stringify(splitFrontmatter(text).data) === JSON.stringify(expected) }
}

/** The folder, beside the deck file, where `vignettes pull` writes the uploaded images of a deck. */
export const PULLED_MEDIA_FOLDER = 'media'

/** Whether a source is an uploaded image `vignettes pull` downloads: placed, written `/media/<name>` exactly, with a media name. */
function isPulledImage(source: ImageSource): boolean {
  return source.source.kind === 'uploaded' && source.placed && source.value.startsWith('/media/') && isMediaName(source.value.slice('/media/'.length))
}

/** The names of the uploaded images of a deck that `vignettes pull` downloads, each once. */
export function pulledImageNames(raw: string): string[] {
  return [...new Set(deckImageSources(raw).filter(isPulledImage).map(source => source.value.slice('/media/'.length)))]
}

/**
 * The text of a deck where each placed source `/media/<name>` whose name is in
 * `names` becomes `media/<name>`, the image `vignettes pull` writes beside the
 * file; `withImageSources` turns it back into the same text. A source with a
 * query or a fragment stays as written. When the front matter reads otherwise
 * once replaced, its sources stay as written.
 */
export function withPulledImages(raw: string, names: ReadonlySet<string>): string {
  const replaced = deckImageSources(raw).flatMap((source) => {
    const name = source.value.slice('/media/'.length)
    return isPulledImage(source) && names.has(name) ? [{ source, value: `${PULLED_MEDIA_FOLDER}/${name}` }] : []
  })
  const { text, frontmatterKept } = replaceAt(raw, replaced)
  return frontmatterKept ? text : replaceAt(raw, replaced.filter(({ source }) => !source.key)).text
}
