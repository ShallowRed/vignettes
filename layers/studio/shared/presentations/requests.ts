import type { PublicationStatus } from '../access/status'
import { z } from 'zod'
import { PublicationStatusSchema } from '../access/status'
import { DeckSlugSchema } from './deck-slug'

/** The shortest password of a semi-private deck. */
export const ACCESS_PASSWORD_MIN_LENGTH = 8
/** Plain password of a semi-private deck, hashed by the server. */
export const AccessPasswordSchema = z.string().min(ACCESS_PASSWORD_MIN_LENGTH).max(200)

/** The name of a deck among the variants of its family. */
export const VariantLabelSchema = z.string().trim().min(1).max(40)

/** The longest label of a snapshot. */
export const SNAPSHOT_LABEL_MAX_LENGTH = 80
export const SnapshotLabelSchema = z.string().trim().min(1).max(SNAPSHOT_LABEL_MAX_LENGTH)

/**
 * What `POST /api/presentations` accepts. A deck starts from a template, with
 * the title and the theme typed in the dialog, or from an imported file, whose
 * frontmatter gives them.
 */
export const CreateDeckSchema = z.union([
  z.object({
    slug: z.string().min(1),
    title: z.string().trim().min(1),
    project: z.string().min(1).optional(),
    theme: z.string().min(1).optional(),
    template: z.string().min(1).optional(),
  }).strict(),
  z.object({
    slug: z.string().min(1),
    project: z.string().min(1).optional(),
    raw: z.string().min(1),
    // The title of a file whose frontmatter has none, typed in the form.
    title: z.string().trim().min(1).optional(),
  }).strict(),
])
export type CreateDeckInput = z.input<typeof CreateDeckSchema>

/**
 * What `PATCH /api/admin/decks/:slug` accepts; `null` clears a column. The
 * title and the theme are absent: each publication reads them from the
 * frontmatter, so a column written here would not outlive the next one. The
 * lifecycle and the frozen bundle are absent too: the freeze and the unfreeze
 * write them, after their checks.
 */
export const DeckMetaPatchSchema = z.object({
  status: PublicationStatusSchema.optional(),
  project: z.string().min(1).nullable().optional(),
  // A path segment of `/p/`.
  alias: DeckSlugSchema.nullable().optional(),
  family: z.string().trim().min(1).max(120).nullable().optional(),
  variantLabel: VariantLabelSchema.nullable().optional(),
  supersededBy: DeckSlugSchema.nullable().optional(),
  // The UI sets it next to the semi-private status, and null clears it.
  accessPassword: AccessPasswordSchema.nullable().optional(),
}).strict()
export type DeckMetaPatch = z.input<typeof DeckMetaPatchSchema>

/**
 * The settings of a deck that a personal token changes: where the deck is
 * filed. `vignettes set` of the command line copies these names.
 */
export const TOKEN_META_FIELDS = ['project', 'alias', 'family', 'variantLabel', 'supersededBy'] as const satisfies readonly (keyof DeckMetaPatch)[]
export type TokenMetaField = typeof TOKEN_META_FIELDS[number]

/** The settings of a deck that open or close it, which a person changes in the studio. */
export const SESSION_META_FIELDS = ['status', 'accessPassword'] as const satisfies readonly (keyof DeckMetaPatch)[]

/** The prefix of the 403 message when a personal token sends a field of `SESSION_META_FIELDS`. */
export const TOKEN_FIELD_REFUSED_PREFIX = 'A personal token cannot change '

/** The `data.reason` of the 409 to a status or a password that the space of the deck does not allow (`Space.publishes`). */
export const SPACE_PRIVATE_REFUSAL = 'space-private'

/** What `PATCH /api/admin/decks/:slug` accepts from a personal token. */
export const TokenDeckMetaPatchSchema = DeckMetaPatchSchema
  .pick(Object.fromEntries(TOKEN_META_FIELDS.map(field => [field, true])) as Record<TokenMetaField, true>)
  .strict()

/** A deck row as a personal token receives it: its slug and the settings a token changes. */
export type TokenDeckMeta = { slug: string } & { [field in TokenMetaField]?: string }

/** A deck row reduced to the fields of a personal token. */
export function tokenDeckMeta(record: TokenDeckMeta): TokenDeckMeta {
  const fields = TOKEN_META_FIELDS.flatMap(field => record[field] === undefined ? [] : [[field, record[field]]])
  return Object.fromEntries([['slug', record.slug], ...fields]) as TokenDeckMeta
}

/**
 * What `POST /api/presentations/:slug/freeze` accepts: the bundle to serve the
 * deck from, and `archive` to archive it.
 */
export const FreezeRequestSchema = z.object({
  bundle: DeckSlugSchema.optional(),
  archive: z.boolean().optional(),
}).strict()
export type FreezeRequest = z.input<typeof FreezeRequestSchema>

/** What `POST /api/presentations/:slug/duplicate` accepts. */
export const DuplicateDeckSchema = z.object({
  slug: DeckSlugSchema,
  title: z.string().trim().min(1).optional(),
  /** `variant`: a version beside the source (a language, a format); `edition`: the deck that replaces it. */
  mode: z.enum(['variant', 'edition']),
  variantLabel: VariantLabelSchema.optional(),
  /** The label the source takes when it had none, so both show on the family card. */
  sourceVariantLabel: VariantLabelSchema.optional(),
}).strict()
export type DuplicateDeckInput = z.input<typeof DuplicateDeckSchema>

/** What `POST /api/presentations/:slug/snapshots` accepts. */
export const SnapshotRequestSchema = z.object({ label: SnapshotLabelSchema.optional() })

/** A version of the family of a deck, as the deck page lists it. */
export interface DeckVariant {
  slug: string
  alias: string | null
  title: string
  variantLabel: string
}

/**
 * What `GET /api/presentations/:slug/viewer` answers: the variants the visitor
 * may open, comment rights on the deck circle and, to whoever may edit the
 * deck, its publication and its folder.
 */
export interface DeckViewer {
  canEdit: boolean
  /** Whether the visitor reads the deck with an account: on the deck origin, the one of its view pass. */
  signedIn: boolean
  variants: DeckVariant[]
  /** Whether anyone may read the published deck, which its page views depend on. */
  publicDeck: boolean
  /** Whether the visitor belongs to the deck circle and may read comments on the published deck. */
  canReadComments: boolean
  /** Whether the visitor may create or answer comments on the published deck. */
  canComment: boolean
  /** Signed-in account id on this deck, or null for an anonymous visitor. */
  currentUserId: number | null
  /** Published version id, populated when `canReadComments || canEdit` is true, null otherwise. */
  versionId: number | null
  published?: boolean
  unpublishedChanges?: boolean
  project?: string | null
}

/** What `GET /api/presentations/:slug?draft` answers to whoever may edit the deck. */
export interface DeckDraftSource {
  content: string
  /** The space of the deck, which names its collaborative room. */
  space: number
  status: PublicationStatus
  title?: string
  from: 'draft' | 'published'
  writable: boolean
  /** Echoed back by a solo save, so a concurrent draft is detected. */
  stamp: number | null
  publishedRaw: string | null
  publishedAt: number | null
  /** The id of the served version, echoed back by a solo save that loaded no draft. */
  publishedVersion: number | null
}
