import type { DeckUrlKind } from './urls.ts'
import { parse } from 'yaml'
import { attributeNamed, componentKey, DECK_ANNOTATIONS, deckComponentNamed } from './components.ts'
import { parseMediaReference } from './extensions.ts'
import { REFUSED_ATTRIBUTES } from './refused-markup.ts'
import { isDeckUrl, isRefusedEmbedUrl } from './urls.ts'

/**
 * The attributes an element of a deck keeps. MDC computes a bound attribute
 * (`:name="…"`) when it renders, from the data of the page or from the text of
 * the expression, after it has checked the text alone; the deck reads that text
 * as a JSON value here, so the renderer receives a plain attribute and every
 * address goes through `isDeckUrl`.
 */

/** The HTML attributes that take an address, by name in lower case without hyphens or colons. */
const URL_ATTRIBUTES: Readonly<Record<string, DeckUrlKind>> = {
  href: 'page',
  src: 'page',
  action: 'page',
  formaction: 'page',
  xlinkhref: 'page',
  poster: 'image',
  datasrc: 'page',
  datapreviewlink: 'page',
  datapreviewimage: 'image',
  datapreviewvideo: 'page',
  databackgroundimage: 'image',
  databackgroundiframe: 'page',
  databackgroundvideo: 'page',
}

// The attributes whose address opens on a click; the others load theirs in the page.
const LINK_ATTRIBUTES = new Set(['href', 'action', 'formaction', 'xlinkhref'])

// Reveal's overlay writes the address of these attributes into its HTML as it is.
const OVERLAY_ATTRIBUTES = new Set(['datapreviewlink', 'datapreviewimage', 'datapreviewvideo'])
const MARKUP_RE = /["<>]/

// The SVG elements that set the attribute `attributeName` names to a value of
// theirs, which no address rule reads.
const ANIMATION_TAGS = new Set(['animate', 'set'])

const BOUND_RE = /^(?::|v-bind:)(.+)$/
// Vue directives MDC applies: a whole object of attributes, a handler, a model.
const DIRECTIVE_RE = /^(?:v-bind$|v-on:|@|v-model)/
// Vue sets `.name` as a property of the element and `^name` as its attribute `name`.
const FORCED_RE = /^[.^]/

// Names that reach the prototype of the object they are set on.
const OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const withoutObjectKeys = (key: string, value: unknown) => OBJECT_KEYS.has(key) ? undefined : value

/** The name of an attribute in lower case without hyphens or colons, so that `data-src`, `dataSrc` and `:data-src` read alike. */
export const attributeKey = (name: string) => name.toLowerCase().replace(/[-:]/g, '')

/** Whether the attribute `name` of an element `tag` takes an address, and which kind. */
export function urlKindOf(tag: string, name: string): DeckUrlKind | undefined {
  const key = attributeKey(name)
  const tagKey = componentKey(tag)
  const images = DECK_ANNOTATIONS.find(annotation => componentKey(annotation.tag) === tagKey)?.images
    ?? deckComponentNamed(tag)?.images
  if (images?.some(image => attributeKey(image) === key))
    return 'image'
  if (tagKey === 'img' && key === 'src')
    return 'image'
  return URL_ATTRIBUTES[key]
}

// The SVG elements that draw the address of their `href`.
const DRAWN_REFERENCE_TAGS = new Set(['image', 'use', 'feimage'])
// The attributes whose address opens in a frame.
const FRAME_ATTRIBUTES = new Set(['datapreviewlink', 'databackgroundiframe'])

/** Whether the browser loads the address that the attribute `name` of an HTML or SVG element `tag` gives, as an image, a sound or a video. */
export function loadsAddress(tag: string, name: string): boolean {
  const key = attributeKey(name)
  if (key === 'href' || key === 'xlinkhref')
    return DRAWN_REFERENCE_TAGS.has(tag.toLowerCase())
  return key === 'background' || (key in URL_ATTRIBUTES && !LINK_ATTRIBUTES.has(key) && !FRAME_ATTRIBUTES.has(key))
}

/**
 * Whether the page of a deck refuses to load the address that the attribute
 * `name` of an element `tag` gives (`isRefusedEmbedUrl`). The deck keeps the
 * attribute.
 */
export function isRefusedEmbed(tag: string, name: string, value: unknown): boolean {
  return urlKindOf(tag, name) !== undefined && !LINK_ATTRIBUTES.has(attributeKey(name)) && isRefusedEmbedUrl(value)
}

/** Whether the attribute `name` of `tag` takes a media reference besides an address: the `src` of `:layout`, or a `mediaLinks` attribute of a component. */
export function acceptsMediaReference(tag: string, name: string): boolean {
  const key = attributeKey(name)
  return (componentKey(tag) === 'layout' && key === 'src')
    || Boolean(deckComponentNamed(tag)?.mediaLinks?.some(attr => attributeKey(attr) === key))
}

export type AttributeReading
  = | { name: string, value: unknown }
    | { refused: 'url' | 'binding' | 'attribute' }

/**
 * One attribute as the deck reads it. A bound attribute keeps its JSON value
 * under its plain name, and is refused when its text is not JSON: it never
 * reads the page's data, and its JSON loses the keys `__proto__`,
 * `constructor` and `prototype`. A directive (`v-bind`, `v-on`, `@`,
 * `v-model`), a name that starts with `.` or `^`, one of these names, an
 * address outside `isDeckUrl`, an address of Reveal's overlay holding markup
 * characters, and an SVG animation of an address are refused, and so is one of
 * `REFUSED_ATTRIBUTES` that the component does not declare as its own. The
 * `src` of `:layout` and the attributes a component lists in `mediaLinks` also
 * take a media reference (`parseMediaReference`), which `resolveSlideMedia` or
 * the component resolves.
 */
export function readAttribute(tag: string, name: string, value: unknown): AttributeReading {
  if (DIRECTIVE_RE.test(name))
    return { refused: 'binding' }
  const bound = BOUND_RE.exec(name)?.[1]
  if (OBJECT_KEYS.has(bound ?? name) || FORCED_RE.test(bound ?? name))
    return { refused: 'binding' }
  let reading = { name, value }
  if (bound) {
    try {
      reading = { name: bound, value: JSON.parse(typeof value === 'string' ? value : JSON.stringify(value), withoutObjectKeys) }
    }
    catch {
      return { refused: 'binding' }
    }
  }
  // An object that a parser gives as it is, as Comark does, loses its prototype keys too.
  else if (value !== null && typeof value === 'object') {
    reading = { name, value: JSON.parse(JSON.stringify(value), withoutObjectKeys) }
  }
  const key = attributeKey(reading.name)
  if (REFUSED_ATTRIBUTES.has(key)) {
    const component = deckComponentNamed(tag)
    if (!component || !attributeNamed(component, reading.name))
      return { refused: 'attribute' }
  }
  const kind = urlKindOf(tag, reading.name)
  if (kind && !isDeckUrl(reading.value, kind) && !(acceptsMediaReference(tag, reading.name) && parseMediaReference(reading.value)))
    return { refused: 'url' }
  if (OVERLAY_ATTRIBUTES.has(key) && MARKUP_RE.test(String(reading.value)))
    return { refused: 'url' }
  if (ANIMATION_TAGS.has(componentKey(tag)) && key === 'attributename' && URL_ATTRIBUTES[attributeKey(String(reading.value))])
    return { refused: 'url' }
  return reading
}

/**
 * Whether the attribute `name` of the component `tag`, which takes a text,
 * holds no text: written alone (`{ratio}`, which MDC reads as `true`), empty,
 * blank, or bound to a JSON value other than a text or a number. A `true`
 * reaches an attribute that `acceptsTrue`. An `object` attribute holds its
 * value when it is an object or a list. The attributes a component does not
 * declare, and its `true`/`false` ones, always hold their value.
 */
export function isValueless(tag: string, name: string, value: unknown): boolean {
  const component = deckComponentNamed(tag)
  const attribute = component && attributeNamed(component, name)
  if (!attribute || attribute.boolean || (attribute.acceptsTrue && value === true))
    return false
  if (attribute.object)
    return value === null || typeof value !== 'object'
  return typeof value === 'string' ? !value.trim() : typeof value !== 'number'
}

/**
 * The attributes of an element that `readAttribute` keeps, without those that
 * hold no text (`isValueless`): the component receives them absent and takes
 * their default.
 */
export function deckAttributes(tag: string, props: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const kept: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(props)) {
    const reading = readAttribute(tag, name, value)
    if ('name' in reading && !isValueless(tag, reading.name, reading.value))
      kept[reading.name] = reading.value
  }
  return kept
}

/** The most attributes a block writes in its `{…}`; past it, the snippets and the properties panel write them in a YAML head between two `---` lines. */
export const MAX_INLINE_ATTRIBUTES = 3

/**
 * The YAML of a text value of an attribute written in the head of a block:
 * as it is when YAML reads it back as the same text, else between double quotes.
 */
export function yamlValueSource(value: string): string {
  try {
    if (value && value === value.trim() && parse(value, { logLevel: 'error' }) === value)
      return value
  }
  catch {}
  return JSON.stringify(value)
}

/**
 * The text of an attribute holding `value`, as MDC reads it back: between
 * double quotes, or single quotes around a double quote. MDC reads no
 * backslash escape and decodes `&quot;`, which a value holding both quotes takes.
 */
export function attributeSource(name: string, value: string): string {
  if (!value.includes('"'))
    return `${name}="${value}"`
  return value.includes('\'') ? `${name}="${value.replaceAll('"', '&quot;')}"` : `${name}='${value}'`
}

// The names a `{{ … }}` binding reads besides the deck's data: MDCRenderer
// (`renderBinding`) also gives it the route, the component map and its own
// functions, and calls a function it finds on the path.
const BINDING_PATH_RE = /\.|\[(\d+)\]/
const MDC_DATA_KEYS = new Set(['tags', 'runtimeData', 'updateRuntimeData'])

/**
 * The keys a `{{ … }}` binding reads in the deck's data, without its `$doc.`
 * prefix; none when it reads anything else, or the prototype of an object.
 */
export function bindingPath(path: string): string[] | undefined {
  const keys = path.trim().split(BINDING_PATH_RE).filter(Boolean)
  if (keys[0] === '$doc' || keys[0] === '$document')
    keys.shift()
  return keys.length > 0 && !keys[0]!.startsWith('$') && !MDC_DATA_KEYS.has(keys[0]!) && !keys.some(key => OBJECT_KEYS.has(key))
    ? keys
    : undefined
}
