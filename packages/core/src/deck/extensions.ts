import type { z } from 'zod'
import type { DeckProblemSeverity } from './check.ts'
import type { DeckComponent, DeckComponentGroup, LocalizedText } from './components.ts'
import type { TextPlace } from './images.ts'
import { PROBLEM_CODES } from './check.ts'
import { DECK_COMPONENT_GROUPS, registerDeckComponents, resetDeckComponents } from './components.ts'
import { isCoreFrontmatterKey } from './schema.ts'

/**
 * The extensions of a deck. A package adds to the format its components and
 * their group in the menus, its media schemes, its key of the frontmatter and its checks. `attributes.ts`,
 * `layout.ts` and `schema.ts` import this module, which imports `check.ts` and
 * `schema.ts`: each module reads the others when its functions run, never when
 * it loads.
 */

/** The frontmatter of a deck, as read: an extension reads its own key there. */
export type DeckMetadata = Readonly<Record<string, unknown>>

/**
 * A kind of `src` of `:layout` written `<name>:<id>`, which the extension
 * resolves to the address of a frame. The core keeps that address only when
 * `isDeckUrl` takes it as a page and `isRefusedEmbedUrl` lets the page load it.
 * `label`, `placeholder` and `icon` are for the layout panel of the editor.
 */
export interface MediaScheme {
  name: string
  label: LocalizedText
  placeholder: LocalizedText
  icon: string
  resolve: (id: string, meta: DeckMetadata) => string | undefined
}

/**
 * A key of the frontmatter, at its root under the name of the extension: its
 * schema, whether the page loads its address as a frame or an image, and its
 * description.
 */
export interface HeaderKey {
  schema: z.ZodType
  embed: boolean
  description: LocalizedText
}

/** A `src` of `:layout` that names a media scheme, placed on its id: 1-based line, 0-based column, length. */
export interface PlacedMediaReference {
  scheme: string
  id: string
  line: number
  column: number
  length: number
}

/** What the command line read at an address that a check named. */
export type AddressRead
  = | { state: 'read', body: unknown }
    | { state: 'failed', reason: 'network' | 'status' | 'not-json' | 'too-large' | 'refused' }

/** A problem that a check finds, placed in the text, with its message in each language. */
export interface CheckFinding {
  code: string
  message: LocalizedText
  line: number
  column: number
  length: number
}

/**
 * A check of the references of one scheme: the severity of each of its codes,
 * the addresses it needs read, and the problems it finds in what was read.
 */
export interface DeckCheck {
  scheme: string
  codes: Readonly<Record<string, DeckProblemSeverity>>
  addresses: (references: readonly PlacedMediaReference[], meta: DeckMetadata) => readonly string[]
  problems: (references: readonly PlacedMediaReference[], reads: ReadonlyMap<string, AddressRead>, meta: DeckMetadata) => readonly CheckFinding[]
}

/** A fenced code block: its language, its text, and the 1-based line of the deck where the text starts. */
export interface BlockCode {
  language: string
  text: string
  line: number
}

/**
 * A block that a block check reads, placed on its `::Name`. `attributes` holds
 * those the component declares, by their declared name, with the value the
 * component receives. `code` is absent when the block holds something else
 * than fenced code, or code that the render may read otherwise.
 */
export interface CheckedBlock extends TextPlace {
  component: string
  attributes: ReadonlyMap<string, TextPlace & { value: unknown }>
  code?: readonly BlockCode[]
}

/**
 * A check of the content of the blocks of one component, from the text of the
 * deck alone: the severity of each of its codes, and the problems it finds in
 * a block. `checkDeck` runs it, in the editor, the command line and at each
 * publication.
 */
export interface BlockCheck {
  component: string
  codes: Readonly<Record<string, DeckProblemSeverity>>
  problems: (block: CheckedBlock) => readonly CheckFinding[]
}

/**
 * The group of the components of an extension in an editor's menus, which each
 * component names in `group`: its label, the icon of a component without one,
 * and the group of the core it follows. With `media`, its components are media
 * of the slide, as those of the group `media`.
 */
export interface ComponentGroup {
  name: string
  label: LocalizedText
  icon: string
  after: DeckComponentGroup
  media?: boolean
}

export interface DeckExtension {
  name: string
  components?: readonly DeckComponent[]
  componentGroup?: ComponentGroup
  mediaSchemes?: readonly MediaScheme[]
  headerKey?: HeaderKey
  checks?: readonly DeckCheck[]
  blockChecks?: readonly BlockCheck[]
}

const SCHEME_NAME_RE = /^[a-z][a-z\d-]*$/
const REFERENCE_RE = /^([a-z][a-z\d-]*):(.+)$/

/** The schemes of the addresses a deck writes, or that a browser reads otherwise. */
const RESERVED_SCHEMES = new Set(['http', 'https', 'data', 'javascript', 'vbscript', 'blob', 'file', 'about', 'mailto'])

let extensions: readonly DeckExtension[] = []

function coreCodes(): string[] {
  return Object.values(PROBLEM_CODES).flatMap(code => typeof code === 'string' ? [code] : Object.values(code))
}

/** The checks of an extension, of its references and of its blocks: they share one set of codes. */
function allChecks(extension: DeckExtension): readonly (DeckCheck | BlockCheck)[] {
  return [...extension.checks ?? [], ...extension.blockChecks ?? []]
}

function refusal(extension: DeckExtension, others: readonly DeckExtension[]): string | undefined {
  const schemes = (extension.mediaSchemes ?? []).map(scheme => scheme.name)
  const otherSchemes = new Set(others.flatMap(other => (other.mediaSchemes ?? []).map(scheme => scheme.name)))
  for (const [index, name] of schemes.entries()) {
    if (!SCHEME_NAME_RE.test(name) || RESERVED_SCHEMES.has(name))
      return `the media scheme name “${name}” is not a name of the form ${SCHEME_NAME_RE.source}, or names an address scheme`
    if (otherSchemes.has(name) || schemes.indexOf(name) !== index)
      return `the media scheme “${name}” is declared twice`
  }
  const group = extension.componentGroup?.name
  if (group && [...DECK_COMPONENT_GROUPS, ...others.map(other => other.componentGroup?.name)].includes(group))
    return `the component group “${group}” is already a group of the core or of an extension`
  if (extension.headerKey && isCoreFrontmatterKey(extension.name))
    return `the frontmatter key “${extension.name}” is a key of the core`
  const taken = new Set([...coreCodes(), ...others.flatMap(other => allChecks(other).flatMap(check => Object.keys(check.codes)))])
  for (const check of allChecks(extension)) {
    if ('component' in check && !extension.components?.some(component => component.name === check.component))
      return `a check reads the component “${check.component}”, which the extension does not declare`
    if ('scheme' in check && !schemes.includes(check.scheme))
      return `a check reads the media scheme “${check.scheme}”, which the extension does not declare`
    for (const code of Object.keys(check.codes)) {
      if (taken.has(code))
        return `the problem code “${code}” is already a code of the core or of an extension`
      taken.add(code)
    }
  }
  return undefined
}

/**
 * Add an extension to the format: its components, their group, its media schemes, its key
 * of the frontmatter and its checks. A package calls it before a deck is
 * read; registering a name again replaces its entry. Throws for a scheme name
 * outside the form or that names an address scheme, a scheme another extension
 * declares, a key of the core, a problem code of the core or of another
 * extension, a group of components of the core or of another extension, and a
 * check of a scheme or a component the extension does not declare.
 */
export function registerDeckExtension(extension: DeckExtension): void {
  const others = extensions.filter(other => other.name !== extension.name)
  const refused = refusal(extension, others)
  if (refused)
    throw new Error(`Deck extension “${extension.name}”: ${refused}.`)
  if (extension.components)
    registerDeckComponents(extension.components)
  extensions = [...others, extension]
}

/** Back to the format without extensions, and to the components the render layer ships. */
export function resetDeckExtensions(): void {
  extensions = []
  resetDeckComponents()
}

/** The groups the extensions declare for their components. */
export function componentGroups(): readonly ComponentGroup[] {
  return extensions.flatMap(extension => extension.componentGroup ?? [])
}

export function mediaSchemes(): readonly MediaScheme[] {
  return extensions.flatMap(extension => extension.mediaSchemes ?? [])
}

/** The keys of the frontmatter the extensions declare, by name. */
export function headerKeys(): ReadonlyMap<string, HeaderKey> {
  return new Map(extensions.flatMap(extension => extension.headerKey ? [[extension.name, extension.headerKey] as const] : []))
}

export function deckChecks(): readonly DeckCheck[] {
  return extensions.flatMap(extension => extension.checks ?? [])
}

export function blockChecks(): readonly BlockCheck[] {
  return extensions.flatMap(extension => extension.blockChecks ?? [])
}

/** A `src` of `:layout` read as a media reference: its scheme, its id, and whether an extension declares the scheme. */
export interface MediaReference {
  scheme: string
  id: string
  registered: boolean
}

/** The media reference `value` writes, `<scheme>:<id>` with a scheme name and an id; undefined for any other value. */
export function parseMediaReference(value: unknown): MediaReference | undefined {
  if (typeof value !== 'string')
    return undefined
  const match = REFERENCE_RE.exec(value)
  if (!match || RESERVED_SCHEMES.has(match[1]!))
    return undefined
  const scheme = match[1]!
  return { scheme, id: match[2]!, registered: mediaSchemes().some(declared => declared.name === scheme) }
}
