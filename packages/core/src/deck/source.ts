import { slugify } from '../slugify.ts'

/**
 * Framework-agnostic port for obtaining a deck's raw markdown (published database
 * version, committed file, …). Server provides concrete adapters; tests use
 * in-memory fakes.
 */
export interface ContentSource {
  readonly id: 'file' | 'db'
  /** Load raw markdown for a ref (slug), or `null` if unreachable. Caching is internal. */
  load: (ref: string) => Promise<{ raw: string } | null>
}

/** Sources keyed by id, injected into server orchestration. */
export type ContentSources = Partial<Record<ContentSource['id'], ContentSource>>

/**
 * Persists a deck's raw markdown back to its source. The editor writes through
 * this port, so the markdown stays what `resolveDeck` reads back.
 */
export interface ContentWriter {
  /** Stable identifier of the writable target. */
  readonly id: 'file' | 'db'
  /**
   * Whether the backing currently accepts writes. Callers gate editing features
   * on this instead of probing infrastructure themselves; adapters answer from
   * their own backing (e.g. baked build assets are read-only).
   */
  isWritable: () => boolean
  /**
   * Persist the full markdown document for a deck slug. Returns the result so a
   * caller can confirm where it landed. Throws on failure rather than silently
   * dropping (a lost edit is worse than a visible error).
   */
  save: (input: DeckWriteInput) => Promise<DeckWriteResult>
}

/**
 * Draft store port: the live collaborative state of a deck as an opaque Y.Doc
 * binary. Deliberately distinct from {@link ContentWriter} — a draft is CRDT
 * transport state, not published markdown; publishing derives markdown from it
 * as an explicit act. Adapters must treat the bytes as opaque.
 */
export interface DraftStore {
  /** Whether drafts can currently be persisted (gates collab sessions). */
  isWritable: () => boolean
  load: (slug: string) => Promise<Uint8Array | null>
  /** Writes the first draft of a deck when it has none: the one creator of its Yjs lineage. Resolves true when this call wrote it. */
  create: (slug: string, ydoc: Uint8Array) => Promise<boolean>
  /**
   * Reads the stored draft (null when there is none) and writes what `merge`
   * returns, in one transaction; an exception of `merge` writes nothing. The
   * adapter hands the bytes over without reading them.
   */
  update: (slug: string, merge: (stored: Uint8Array | null) => Uint8Array) => Promise<void>
  /**
   * Last-save stamp (epoch ms), null when no draft exists. Solo saves send the
   * stamp they loaded so the server can refuse to overwrite a draft someone
   * else saved in between, instead of silently losing their work.
   */
  stamp: (slug: string) => Promise<number | null>
}

/** What to write — validated by `prepareDeckWrite`. */
export interface DeckWriteInput {
  /** Deck slug (filename without `.md`). */
  slug: string
  /** The full markdown document (frontmatter + body) to persist. */
  raw: string
}

export interface DeckWriteResult {
  /** Storage key / relative path the markdown was written to. */
  key: string
  /** Bytes written. */
  bytes: number
}

/** A slug is a single path segment: letters, digits, `-`, `_` (no `/`, no `..`). */
const SLUG_RE = /^[a-z0-9][\w-]*$/i

/** A valid deck slug — also the collab document-name convention. */
export function isDeckSlug(name: string): boolean {
  return typeof name === 'string' && SLUG_RE.test(name)
}

/** The slug of a deck file, by its name without its folders: the name without `.md`. */
export function deckFileSlug(name: string): string {
  return name.replace(/\.md$/, '')
}

/** The deck slug a free text gives: lower case, accents and other signs dropped. */
export function slugifyDeck(value: string): string {
  return slugify(value, { lower: true, strict: true })
}

export interface PreparedDeckWrite {
  /** Validated slug. */
  slug: string
  /** Default storage key `"<slug>.md"` (flat layout; adapters may write to the deck's existing key). */
  key: string
  /** The markdown to persist (unchanged; kept for a single object to pass on). */
  raw: string
}

/**
 * The longest text of a deck, in UTF-16 code units. On 0.5 CPU and 512 MB, the
 * container of the production server, a list stops the process for lack of
 * memory between 425 and 500 KB, short paragraphs between 500 and 750 KB, and a
 * line of unclosed footnote calls (`[^a`) or of e-mail addresses at 425 KB. Some
 * shorter texts do too: the server reads the decks in a thread, whose limits
 * refuse them (docs/decisions/0036).
 */
export const MAX_DECK_LENGTH = 100_000

/**
 * The largest JSON body a route of the studio reads, in bytes: thirty times a
 * deck of 60 KB, and `content:push` sends the decks it names in one request.
 */
export const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024

/** The `data.reason` of the 400 that refuses to add a deck to a space at its limit; `data.limit` gives the number of decks. */
export const DECK_LIMIT_REFUSAL = 'deck-limit'

/** The `data.reason` of the 400 that refuses to add a folder to a space at its limit; `data.limit` gives the number of folders. */
export const FOLDER_LIMIT_REFUSAL = 'folder-limit'

/** The `data.reason` of the 400 that refuses to publish, to add a deck or to keep a snapshot in a space whose texts reach their limit; `data.limit` gives it in bytes. */
export const TEXT_LIMIT_REFUSAL = 'text-limit'

/** The `data.reason` of the 429 that refuses a text to an account that wrote too much of it in a few minutes. */
export const TEXT_VOLUME_REFUSAL = 'text-volume'

/** Why `prepareDeckWrite` refuses a write: a slug outside `isDeckSlug`, an empty text, a text longer than `MAX_DECK_LENGTH`, or one with a null character, which PostgreSQL does not store. */
export type DeckWriteRefusal = 'slug' | 'empty' | 'too-long' | 'null-character'

/** A write that `prepareDeckWrite` refuses; the message names the reason. */
export class DeckWriteError extends Error {
  readonly reason: DeckWriteRefusal

  constructor(reason: DeckWriteRefusal, message: string) {
    super(message)
    this.reason = reason
  }
}

/**
 * Validate a write request and derive its storage key. Throws a
 * `DeckWriteError` when the slug could escape the content directory, or when
 * the markdown is empty, longer than `MAX_DECK_LENGTH`, or holds a null character.
 */
export function prepareDeckWrite(input: DeckWriteInput): PreparedDeckWrite {
  const { slug, raw } = input

  if (!isDeckSlug(slug))
    throw new DeckWriteError('slug', `Invalid slug "${slug}" — must match ${SLUG_RE} (single path segment, no slashes)`)

  if (typeof raw !== 'string' || raw.length === 0)
    throw new DeckWriteError('empty', 'Refusing to write empty markdown (a blank save would wipe the deck)')

  if (raw.length > MAX_DECK_LENGTH)
    throw new DeckWriteError('too-long', `The deck holds more than ${MAX_DECK_LENGTH} characters`)

  if (raw.includes('\0'))
    throw new DeckWriteError('null-character', 'The deck holds a null character')

  return { slug, key: `${slug}.md`, raw }
}
