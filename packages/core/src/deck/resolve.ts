import type { DeckMeta } from './schema.ts'
import { isKnownTheme } from '../theme/tokens.ts'
import { splitFrontmatter, stringifyDocument } from './frontmatter.ts'
import { isCoreFrontmatterKey, parseDeckMeta } from './schema.ts'

/**
 * The single deck resolver. Pure: takes already-fetched raw markdown (I/O lives
 * behind the `ContentSource` port in the handlers) and returns one validated
 * answer to "what is the config of this deck?". The markdown is the only truth —
 * frontmatter for the config, the rest for the body.
 */
export interface ResolveDeckInput {
  /** Raw stub markdown; its frontmatter is the config of the deck. */
  stub?: string
  /** Throw on invalid frontmatter instead of warning (tests/tooling). */
  strict?: boolean
  label?: string
  /**
   * Values that replace keys of extensions in the frontmatter the deck writes;
   * a key the deck leaves out stays out, and a key of the core is refused. A
   * frozen bundle points the address key of an extension at the copy it carries.
   */
  headerValues?: Readonly<Record<string, string>>
}

export interface DeckProvenance {
  bodyFrom: 'stub' | 'none'
  /** Contributing layers, e.g. `['stub']`. */
  layers: string[]
  /** Non-fatal diagnostics (e.g. an unknown theme name). */
  warnings: string[]
}

export interface ResolvedDeck {
  meta: DeckMeta
  /** Slide body, frontmatter stripped. */
  body: string
  /** Full document (frontmatter + body) for the API/wire contract. */
  content: string
  provenance: DeckProvenance
}

export function resolveDeck(input: ResolveDeckInput): ResolvedDeck {
  const { stub, strict, label, headerValues = {} } = input

  const stubDoc = stub != null
    ? splitFrontmatter(stub)
    : { data: {} as Record<string, unknown>, body: '', hasFrontmatter: false }

  const layers: string[] = []
  if (stubDoc.hasFrontmatter)
    layers.push('stub')

  // Validate once, derive types, coerce numerics.
  const { meta } = parseDeckMeta({ ...stubDoc.data }, { strict, label })

  for (const [key, value] of Object.entries(headerValues)) {
    if (isCoreFrontmatterKey(key))
      throw new Error(`the frontmatter key "${key}" is a key of the core`)
    if (meta[key] !== undefined)
      meta[key] = value
  }

  // Unknown themes are recorded, not rejected, so a CSS-only theme or a typo
  // surfaces in provenance without taking a production deck dark.
  const warnings: string[] = []
  if (typeof meta.theme === 'string' && !isKnownTheme(meta.theme))
    warnings.push(`unknown theme "${meta.theme}" (no tokens entry)`)

  const body = stub != null ? stubDoc.body : ''
  const bodyFrom: DeckProvenance['bodyFrom'] = stub != null ? 'stub' : 'none'

  return {
    meta,
    body,
    content: stringifyDocument(meta as Record<string, unknown>, body),
    provenance: { bodyFrom, layers, warnings },
  }
}
