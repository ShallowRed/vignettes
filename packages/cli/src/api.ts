import { z } from 'zod'

// The answers of the studio routes the command line reads, a copy of their
// handlers in layers/studio/server/api; test/unit/cli-routes.test.ts compares
// them. Each schema accepts fields it does not name, since the routes have no
// version.

export interface Route<Answer> {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** The route as `TOKEN_ROUTES` names it, `:slug` for the slug of a deck. */
  path: string
  answer: z.ZodType<Answer>
}

const CurrentTokenSchema = z.object({
  login: z.string(),
  role: z.string(),
  name: z.string(),
  prefix: z.string(),
  scope: z.string(),
  expiresAt: z.string(),
  space: z.object({ id: z.number(), slug: z.string() }).optional(),
  spaces: z.array(z.object({ id: z.number(), slug: z.string(), name: z.string(), role: z.string() })).optional(),
})

/**
 * The account and the token of the request, from `api/tokens/current.get.ts`,
 * with the role of the account in the space the address names, else in the first
 * one. An instance whose addresses name their space gives that `space`, `slug`
 * being its name, and the `spaces` of the account with its role in each.
 */
export type CurrentToken = z.infer<typeof CurrentTokenSchema>

export const CURRENT_TOKEN: Route<CurrentToken> = { method: 'GET', path: '/api/tokens/current', answer: CurrentTokenSchema }

/** The revocation of the token of the request, from `api/tokens/current.delete.ts`. */
export const REVOKE_TOKEN: Route<{ action: 'revoked' }> = { method: 'DELETE', path: '/api/tokens/current', answer: z.object({ action: z.literal('revoked') }) }

/**
 * The folders the account sees, from `api/projects.get.ts`: the path, the
 * top-level folder of a subfolder, the title, the grant of the account on each,
 * and whether it may create a deck there, on an instance that says so.
 */
export const PROJECTS: Route<{ slug: string, parent?: string, title?: string, myGrant?: string, canCreateDeck?: boolean }[]> = {
  method: 'GET',
  path: '/api/projects',
  answer: z.array(z.object({ slug: z.string(), parent: z.string().optional(), title: z.string().optional(), myGrant: z.string().optional(), canCreateDeck: z.boolean().optional() })),
}

/** The row of a created folder, from `api/admin/projects/index.post.ts`. */
export const CREATE_FOLDER: Route<{ slug: string, title?: string }> = {
  method: 'POST',
  path: '/api/admin/projects',
  answer: z.object({ slug: z.string(), title: z.string().optional() }),
}

const DeckDraftSchema = z.object({
  content: z.string(),
  from: z.enum(['draft', 'published']),
  stamp: z.number().nullable(),
  publishedRaw: z.string().nullable(),
  publishedVersion: z.number().nullable(),
})

/** The draft of a deck, else its published text, with its stamp, from `api/presentations/[slug].get.ts` with `?draft`. */
export const DECK_DRAFT: Route<z.infer<typeof DeckDraftSchema>> = { method: 'GET', path: '/api/presentations/:slug', answer: DeckDraftSchema }

/** The row of a created deck, from `api/presentations.post.ts`. */
export const CREATE_DECK: Route<{ slug: string }> = { method: 'POST', path: '/api/presentations', answer: z.object({ slug: z.string() }) }

/** A saved draft, from `api/presentations/[slug].put.ts`: `draftDigest` repeats the digest of the draft read, on an instance that checks it. */
export const SAVE_DRAFT: Route<{ stamp: number | null, draftDigest?: string | null }> = {
  method: 'PUT',
  path: '/api/presentations/:slug',
  answer: z.object({ stamp: z.number().nullable(), draftDigest: z.string().nullable().optional() }),
}

/**
 * A publication, from `api/presentations/[slug]/publish.post.ts`: `digest`
 * repeats the digest of the text sent, and `expectedPublished` the digest of
 * the published version read, or null, on an instance that checks them.
 * `keptPrivate` says that the text asks for a status the space does not allow.
 */
export const PUBLISH_DECK: Route<{ ok: boolean, bytes: number, digest?: string, expectedPublished?: string | null, keptPrivate?: boolean }> = {
  method: 'POST',
  path: '/api/presentations/:slug/publish',
  answer: z.object({ ok: z.boolean(), bytes: z.number(), digest: z.string().optional(), expectedPublished: z.string().nullable().optional(), keptPrivate: z.boolean().optional() }),
}

/** An uploaded image, from `api/media.post.ts`. */
export const UPLOAD_MEDIA: Route<{ src: string }> = { method: 'POST', path: '/api/media', answer: z.object({ src: z.string() }) }

const LifecycleChangeSchema = z.object({
  slug: z.string(),
  lifecycle: z.string(),
  frozenBundle: z.string().nullable(),
})

/** The state of a deck after its freeze or its unfreeze, from `utils/deck-lifecycle.ts`. */
export type LifecycleChange = z.infer<typeof LifecycleChangeSchema>

/** A freeze, from `api/presentations/[slug]/freeze.post.ts`; a refusal answers 409 with a code of `LIFECYCLE_REFUSALS` in `data.reason`. */
export const FREEZE_DECK: Route<LifecycleChange> = { method: 'POST', path: '/api/presentations/:slug/freeze', answer: LifecycleChangeSchema }

/** An unfreeze, from `api/presentations/[slug]/unfreeze.post.ts`, refused as a freeze is. */
export const UNFREEZE_DECK: Route<LifecycleChange> = { method: 'POST', path: '/api/presentations/:slug/unfreeze', answer: LifecycleChangeSchema }

/** The settings of a deck that `set` sends, a copy of `TOKEN_META_FIELDS` of `layers/studio/shared/presentations/requests.ts`. */
export const SET_DECK_META_FIELDS = ['project', 'alias', 'family', 'variantLabel', 'supersededBy'] as const

export const DeckMetaAnswerSchema = z.object({
  slug: z.string(),
  project: z.string().optional(),
  alias: z.string().optional(),
  family: z.string().optional(),
  variantLabel: z.string().optional(),
  supersededBy: z.string().optional(),
})

/** The settings of a deck after `set`, a field absent when its column is empty. */
export type DeckMetaAnswer = z.infer<typeof DeckMetaAnswerSchema>

/** The settings of a deck in the words of the command line, null when the deck has none. */
export interface DeckSettings {
  /** The folder of the deck, its `project`. */
  folder: string | null
  /** The stable address (`/p/<alias>`) of the deck. */
  alias: string | null
  family: string | null
  /** The label of the deck among the variants of its family. */
  variant: string | null
  /** The slug of the deck that replaces this one. */
  replacedBy: string | null
}

/** The settings of a deck from an answer of the instance, which leaves out an empty column. */
export function settingsOf(answer: Omit<DeckMetaAnswer, 'slug'>): DeckSettings {
  return {
    folder: answer.project ?? null,
    alias: answer.alias ?? null,
    family: answer.family ?? null,
    variant: answer.variantLabel ?? null,
    replacedBy: answer.supersededBy ?? null,
  }
}

/**
 * A change of the settings of a deck, from `api/admin/decks/[slug].patch.ts`,
 * or with `?dry-run` the settings it would give; a token receives the fields
 * of `SET_DECK_META_FIELDS`.
 */
export const SET_DECK_META: Route<DeckMetaAnswer> = { method: 'PATCH', path: '/api/admin/decks/:slug', answer: DeckMetaAnswerSchema }

/** The stored text of a deck, its published version or with `?draft` its draft, from `api/presentations/[slug]/markdown.get.ts`: a `text/markdown` answer, which `callMarkdown` reads. */
export const DECK_MARKDOWN = { method: 'GET', path: '/api/presentations/:slug/markdown' } as const satisfies Omit<Route<unknown>, 'answer'>

/**
 * A deck of the catalog as a personal token receives it, from `api/presentations.get.ts`:
 * the fields of `TOKEN_LIST_FIELDS`; the catalog omits `canEdit` and `unpublishedChanges`
 * when false, and `published` for an account without a privileged role.
 */
export const ListedDeckSchema = z.object({
  slug: z.string(),
  title: z.string(),
  status: z.string(),
  project: z.string().optional(),
  alias: z.string().optional(),
  lifecycle: z.string().optional(),
  published: z.boolean().optional(),
  canEdit: z.boolean().optional(),
  unpublishedChanges: z.boolean().optional(),
  theme: z.string().optional(),
  family: z.string().optional(),
  variantLabel: z.string().optional(),
  supersededBy: z.string().optional(),
  /** The last change, in milliseconds. */
  updatedAt: z.number().optional(),
})

/** The decks the account of the token sees in the catalog, from `api/presentations.get.ts`. */
export const LIST_DECKS: Route<z.infer<typeof ListedDeckSchema>[]> = { method: 'GET', path: '/api/presentations', answer: z.array(ListedDeckSchema) }

export const CommentMessageAnswerSchema = z.object({
  id: z.number(),
  threadId: z.number(),
  body: z.string(),
  authorLogin: z.string().nullable(),
  authorName: z.string().nullable(),
  authorAvatarUrl: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  editedAt: z.string().nullable(),
  /** Set on a first message deleted under its replies; absent before the instance keeps them. */
  deletedAt: z.string().nullable().optional(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
})

/** A comment message in the answers of the comment routes. */
export type CommentMessageAnswer = z.infer<typeof CommentMessageAnswerSchema>

export const CommentThreadAnswerSchema = z.object({
  id: z.number(),
  deckSlug: z.string(),
  versionId: z.number(),
  versionNumber: z.number(),
  slideIndexH: z.number(),
  slideIndexV: z.number(),
  slideSlug: z.string().nullable(),
  slideTitle: z.string().nullable(),
  frameIndex: z.number().nullable(),
  frameKind: z.enum(['image', 'iframe']).nullable(),
  frameSrc: z.string().nullable(),
  frameLabel: z.string().nullable(),
  xRatio: z.number().nullable(),
  yRatio: z.number().nullable(),
  status: z.enum(['open', 'resolved']),
  authorLogin: z.string().nullable(),
  resolvedByLogin: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  canResolve: z.boolean(),
  messages: z.array(CommentMessageAnswerSchema),
})

/** A comment thread in the answers of the comment routes. */
export type CommentThreadAnswer = z.infer<typeof CommentThreadAnswerSchema>

export const DeckCommentsAnswerSchema = z.object({
  currentVersionId: z.number().nullable(),
  currentVersionNumber: z.number().nullable(),
  threads: z.array(CommentThreadAnswerSchema),
})

export type DeckCommentsAnswer = z.infer<typeof DeckCommentsAnswerSchema>

/** The comment threads of a published deck, from `api/presentations/[slug]/comments/index.get.ts`. */
export const LIST_COMMENTS: Route<DeckCommentsAnswer> = {
  method: 'GET',
  path: '/api/presentations/:slug/comments',
  answer: DeckCommentsAnswerSchema,
}

/** The longest message a comment holds, of layers/studio/shared/comments/schemas.ts; test/unit/cli-routes.test.ts compares it. */
export const MAX_COMMENT_LENGTH = 4000

/** The message of the refusal 429 of a comment write, of layers/studio/server/utils/comments.ts; test/unit/cli-routes.test.ts compares it. */
export const TOO_MANY_COMMENT_WRITES = 'Too many comment actions, try again later'

/** A posted reply on a comment thread, from `api/presentations/[slug]/comments/[id]/replies.post.ts`. */
export const REPLY_COMMENT: Route<CommentMessageAnswer> = {
  method: 'POST',
  path: '/api/presentations/:slug/comments/:id/replies',
  answer: CommentMessageAnswerSchema,
}

/** A comment thread whose status changed, from `api/presentations/[slug]/comments/[id].patch.ts`. */
export const UPDATE_COMMENT_STATUS: Route<CommentThreadAnswer> = {
  method: 'PATCH',
  path: '/api/presentations/:slug/comments/:id',
  answer: CommentThreadAnswerSchema,
}

/** An uploaded image, from `routes/media/[...path].ts`: its bytes, which `callMedia` reads. */
export const MEDIA_FILE = { method: 'GET', path: '/media/**:path' } as const satisfies Omit<Route<unknown>, 'answer'>

/**
 * The message of the refusal of a route to a token, of `personal-token.ts`, which
 * `callInstance` reads; test/unit/cli-routes.test.ts compares it.
 */
export const ROUTE_REFUSED = 'This route does not accept a personal token'

/**
 * The prefix of the 403 refusal when an instance refuses a setting of `set` to
 * a token, of `requests.ts`; test/unit/cli-routes.test.ts compares it.
 */
export const TOKEN_FIELD_REFUSED_PREFIX = 'A personal token cannot change '

/** The JSON error of a route, as Nitro writes it. */
export const ErrorBodySchema = z.object({
  statusCode: z.number().optional(),
  statusMessage: z.string().optional(),
  data: z.unknown().optional(),
})

/** Every route the command line calls. */
export const ROUTES: Omit<Route<unknown>, 'answer'>[] = [CURRENT_TOKEN, REVOKE_TOKEN, PROJECTS, CREATE_FOLDER, LIST_DECKS, LIST_COMMENTS, REPLY_COMMENT, UPDATE_COMMENT_STATUS, DECK_DRAFT, DECK_MARKDOWN, CREATE_DECK, SAVE_DRAFT, PUBLISH_DECK, UPLOAD_MEDIA, MEDIA_FILE, FREEZE_DECK, UNFREEZE_DECK, SET_DECK_META]
