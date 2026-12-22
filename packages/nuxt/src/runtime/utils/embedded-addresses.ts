import type { MDCElement } from '@nuxtjs/mdc'
import { attributeKey, componentKey, loadsAddress } from '@vignettes/core/deck'

/** Gives an address another one, undefined to leave it (`DECK_IMAGE_URL`). */
export type ResolveAddress = (src: string) => string | undefined

// CSS closes what the end of a value leaves open, and a string may escape its quotes.
const CSS_URL_RE = /url\((?:\s*"((?:[^"\\]|\\.)*)(?:"\s*\)?|$)|\s*'((?:[^'\\]|\\.)*)(?:'\s*\)?|$)|([^)"']*)(?:\)|$))/gi
// An `image-set()`, with one level of functions, then its strings: an address, unless `url()` or `type()` holds it.
const CSS_IMAGE_SET_RE = /image-set\((?:[^()]|\([^()]*\))*(?:\)|$)/gi
const CSS_IMAGE_SET_STRING_RE = /(?:url|type)\([^)]*\)|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/gi
const CSS_ESCAPE_RE = /\\(?:([0-9a-f]{1,6})\s?|(.))/gi
// A letter written by its code, as in `\75rl(…)`.
const CSS_LETTER_RE = /\\0{0,4}([46][1-9a-f]|[57][0-9a])\s?/gi
// The SVG attributes whose value may be a `url()`, as `style`.
const CSS_ATTRIBUTES = new Set(['style', 'fill', 'stroke', 'mask', 'filter', 'clippath', 'marker', 'markerstart', 'markermid', 'markerend', 'cursor'])

const unescaped = (address: string) => address.replace(CSS_ESCAPE_RE, (_, code, char) => code ? String.fromCodePoint(Math.min(Number.parseInt(code, 16), 0x10FFFF)) : char)

/** An address without the characters that would end it where it is written; what it holds encoded stays as it is. */
const encoded = (address: string) => encodeURI(address).replace(/%25([0-9a-f]{2})/gi, '%$1')

/** A CSS value with the addresses it loads as `resolve` gives them, without quotes: the value may stand between some. */
export function resolvedCss(css: string, resolve: ResolveAddress): string {
  const replaced = (written: string, address: string | undefined) => {
    const resolved = address === undefined ? undefined : resolve(unescaped(address))
    return resolved === undefined ? written : `url(${encoded(resolved).replace(/[()']/g, char => `%${char.charCodeAt(0).toString(16)}`)})`
  }
  return css
    .replace(CSS_LETTER_RE, (_, code) => String.fromCharCode(Number.parseInt(code, 16)))
    .replace(CSS_URL_RE, (written, double, single, bare) => replaced(written, double ?? single ?? bare.trim()))
    .replace(CSS_IMAGE_SET_RE, set => set.replace(CSS_IMAGE_SET_STRING_RE, (written, double, single) => replaced(written, double ?? single)))
}

/**
 * The declarations of a `style`, or the value of one property, as the browser
 * reads and writes them: each `url()` closed, and its text without escapes. The
 * element stays out of the page and loads nothing. A value without a function
 * holds no address and stays as written, and so does any value on a server.
 */
function readCss(css: string, property?: string): string {
  if (typeof document === 'undefined' || !css.includes('('))
    return css
  const { style } = document.implementation.createHTMLDocument('').createElement('span')
  if (!property) {
    style.cssText = css
    return style.cssText
  }
  const name = property.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
  // `setProperty` takes the priority apart, and refuses it in the value.
  const value = css.replace(/\s*!\s*important\s*$/i, '')
  style.setProperty(name, value)
  return style.getPropertyValue(name) + css.slice(value.length)
}

/** Each candidate of a `srcset`: its address, which ends at a space, then its width or its density. */
function resolvedSrcset(srcset: string, resolve: ResolveAddress): string {
  return srcset.replace(/(^|,)(\s*)([^\s,]\S*)/g, (written, comma, space, address) => {
    const [end = ''] = /,+$/.exec(address) ?? []
    const resolved = resolve(address.slice(0, address.length - end.length))
    return resolved === undefined ? written : `${comma}${space}${encoded(resolved)}${end}`
  })
}

// What Reveal takes for an image in `data-background`, which may be a color.
const BACKGROUND_IMAGE_RE = /\.(?:svg|png|jpe?g|gif|bmp|webp)(?:[?#\s]|$)/i

// The image of a node (`A@{ img: "plan.png" }`), and those of the HTML of a label.
// The quotes, escaped in the text of a directive, stay as written.
const MERMAID_IMAGE_RE = /(\bimg\s*:\s*|\b(?:src|poster|background)\s*=\s*|<(?:image|use)\b[^>]+?\bhref\s*=\s*|@import\s+)(?:(\\?["'])(.*?)\2|([^\s"',}>\\][^\s,}>]*))/gi
const MERMAID_SRCSET_RE = /(\bsrcset\s*=\s*)(["'])(.*?)\2/gi

/** The source of a Mermaid diagram with the addresses that the drawing would load as `resolve` gives them. */
export function resolvedMermaid(code: string, resolve: ResolveAddress): string {
  return resolvedCss(code, resolve)
    .replace(MERMAID_SRCSET_RE, (_, start, quote, srcset) => `${start}${quote}${resolvedSrcset(srcset, resolve)}${quote}`)
    .replace(MERMAID_IMAGE_RE, (written, start, quote, quoted, bare) => {
      const resolved = resolve(quoted ?? bare)
      const mark = quote ?? (start.trimEnd().endsWith(':') ? '"' : '')
      return resolved === undefined ? written : `${start}${mark}${encoded(resolved)}${mark}`
    })
}

/** Each text of a value that a deck binds, such as the object of a style or a list. */
function eachText(value: unknown, change: (text: string) => string): unknown {
  if (typeof value === 'string')
    return change(value)
  if (Array.isArray(value))
    return value.map(item => eachText(item, change))
  return value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, eachText(item, change)])) : value
}

/**
 * The attributes of an element with the addresses that the browser would load as
 * `resolve` gives them. A component (`component`) and the image of the prose
 * resolve the images they declare themselves, and a frame keeps its address.
 */
export function resolvedAttributes({ tag, props }: MDCElement, resolve: ResolveAddress, component: boolean): MDCElement['props'] {
  const own = (key: string) => component || componentKey(tag) === 'iframe' || (tag === 'img' && key === 'src')
  return Object.fromEntries(Object.entries(props ?? {}).map(([name, value]) => {
    const key = attributeKey(name)
    if (key === 'style' && value !== null && typeof value === 'object' && !Array.isArray(value))
      return [name, Object.fromEntries(Object.entries(value).map(([property, item]) => [property, typeof item === 'string' ? resolvedCss(readCss(item, property), resolve) : item]))]
    if (CSS_ATTRIBUTES.has(key))
      return [name, eachText(value, text => resolvedCss(readCss(text, key === 'style' ? undefined : name), resolve))]
    if (key === 'srcset' || key === 'datasrcset')
      return [name, eachText(value, text => resolvedSrcset(text, resolve))]
    if (key === 'databackground')
      return [name, eachText(value, text => BACKGROUND_IMAGE_RE.test(text) ? resolve(text) ?? text : text)]
    return [name, loadsAddress(tag, name) && !own(key) ? eachText(value, text => resolve(text) ?? text) : value]
  }))
}
