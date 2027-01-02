import type { AccountStore, DeckGrant, Lifecycle, MemberStore, PublicationStatus, TokenScope } from '#shared/access'
import type { CommentFrameKind, CommentStatus } from '#shared/comments'
import type { Author, PublishedEntry, PublishedEntryDetail } from '#shared/presentations'
import type { Project, ProjectDirectory } from '#shared/projects'
import type { OpeningRefusal, SpaceKind, SpaceOpening } from '#shared/spaces'
import type { ContentSource, ContentWriter, DeckDirectory, DeckWriteInput, DeckWriteResult, DraftStore } from '@vignettes/core/deck'

/**
 * The storage ports: one interface per store, and `InstanceStores` and
 * `SpaceStores`, the sets an adapter provides. Every method returns a promise,
 * and an operation that must be atomic is one method, which the adapter runs in
 * one transaction. An adapter lives in `server/db/<driver>/`, and
 * `server/db/open.ts` opens it.
 */

/**
 * The writer of the published versions. Its caller says whether the publisher
 * may set the access of a row that is not managed from the text it publishes
 * (`publicationAccess` of `#shared/presentations`).
 */
export type DeckContentWriter = Omit<ContentWriter, 'save'> & {
  /**
   * With `expectedPublishedVersion`, the save writes only while the served
   * version of the deck is that one, null for none, and throws
   * `PublishedVersionChangedError` otherwise.
   */
  save: (input: DeckWriteInput & { actor: Author, accessFromText: boolean, expectedPublishedVersion?: number | null }) => Promise<DeckWriteResult>
}

/** Another publication changed the served version of a deck since its caller read it. */
export class PublishedVersionChangedError extends Error {
  constructor(slug: string) {
    super(`The published version of ${slug} changed meanwhile`)
    this.name = 'PublishedVersionChangedError'
  }
}

/** The parent of a folder is trashed or gone: no subfolder is created or restored under it. */
export class ParentFolderNotLiveError extends Error {
  constructor(parent: string) {
    super(`The folder ${parent} is not live`)
    this.name = 'ParentFolderNotLiveError'
  }
}

/** The published versions of the decks: the content ports, plus the date of the served version. */
export interface DeckContent {
  source: ContentSource
  /** `save` publishes: one new version, and the deck row with the title and the theme of its frontmatter. */
  writer: DeckContentWriter
  /** When the served version was published; null when the deck has none. */
  publishedAt: (slug: string) => Promise<Date | null>
  /** The id of the served version; null when the deck has none. */
  publishedVersion: (slug: string) => Promise<number | null>
}

/**
 * Deck catalog/access metadata read from the database, the truth for `managed`
 * rows (published or admin-edited). Draft-only anchor rows are reported
 * unmanaged so file frontmatter keeps authority over them.
 */
export interface DeckMetaRecord {
  slug: string
  title: string
  status: PublicationStatus
  lifecycle: Lifecycle
  theme?: string
  project?: string
  alias?: string
  frozenBundle?: string
  accessPasswordHash?: string
  family?: string
  variantLabel?: string
  supersededBy?: string
  managed: boolean
  published: boolean
}

/**
 * What {@link DeckMetaStore.update} accepts. The fields a deck may drop take
 * `null` to clear the column, where the record reports them absent.
 */
export type DeckMetaPatch = Partial<
  Pick<DeckMetaRecord, 'title' | 'status' | 'lifecycle'>
  & Record<'project' | 'theme' | 'alias' | 'frozenBundle' | 'accessPasswordHash' | 'family' | 'variantLabel' | 'supersededBy', string | null>
>

/** What {@link DeckMetaStore.setLifecycle} writes. */
export interface LifecycleState {
  lifecycle: Lifecycle
  frozenBundle?: string
}

export interface DeckMetaStore {
  /** The live deck; null when it has no row or is in the trash. */
  get: (slug: string) => Promise<DeckMetaRecord | null>
  /** True if the slug is taken by any row, trashed included: the create guard. */
  existsIncludingTrashed: (slug: string) => Promise<boolean>
  /**
   * True when a row exists for this slug and it is in the trash. The write
   * guard: `get()` returns null both for a brand-new deck (editable) and a
   * trashed one (not), so edit paths need this to tell them apart.
   */
  isTrashed: (slug: string) => Promise<boolean>
  listManaged: () => Promise<DeckMetaRecord[]>
  /** Trashed decks (soft-deleted), for the corbeille listing. */
  listTrashed: () => Promise<DeckMetaRecord[]>
  /**
   * Admin metadata edit, the second way a deck becomes `managed` (its row
   * turns into the metadata truth, shadowing file frontmatter).
   */
  update: (slug: string, patch: DeckMetaPatch) => Promise<DeckMetaRecord>
  /**
   * Replace the password hash of a deck while it is still `from`, without
   * touching `updatedAt`: a visitor's unlock writes it, not an edit. Returns
   * false when the row holds another hash.
   */
  replacePasswordHash: (slug: string, from: string, to: string) => Promise<boolean>
  /**
   * Write the lifecycle of a live deck, and its bundle when `state` names one,
   * while the row still holds `expected.lifecycle` and, when given,
   * `expected.publishedVersion`. Leaves `managed` and every other column as they
   * are. Returns false when the row is absent, trashed or holds other values.
   */
  setLifecycle: (slug: string, state: LifecycleState, expected: { lifecycle: Lifecycle, publishedVersion?: number }) => Promise<boolean>
  /** Move a deck to the trash (reversible). Returns false when nothing existed. */
  softDelete: (slug: string) => Promise<boolean>
  /** Bring a trashed deck back. Returns false when nothing was trashed. */
  restore: (slug: string) => Promise<boolean>
  /**
   * Erase every database trace of a deck: grants, redirect aliases, draft,
   * media keys, snapshots, versions, then the row itself, in one transaction.
   * Returns false when nothing existed. This is permanent: the "empty the
   * trash" primitive.
   */
  purge: (slug: string) => Promise<boolean>
  /** The project a deck row is filed in, trashed rows included; null without one. */
  projectOf: (slug: string) => Promise<string | null>
  /** The project of every deck row, trashed rows included, by slug. */
  projectsBySlug: () => Promise<Map<string, string | null>>
}

/** A trashed project plus how many of its decks were trashed with it. */
export interface TrashedProject extends Project {
  deletedAt: Date
}

export interface ProjectInput {
  title: string
  color?: string | null
  icon?: string | null
  /** A live top-level folder, checked by the caller; the folder is created under it. */
  parent?: string | null
  /** One segment, validated by the caller (shape and uniqueness under `parent`); derived from the title when absent. */
  slug?: string
}

export interface ProjectPatch {
  title?: string
  color?: string | null
  icon?: string | null
  order?: number
}

/**
 * Project lifecycle writes (create / rename / trash / restore / purge). The read
 * side is the {@link ProjectDirectory}, which leaves trashed rows out. A project
 * owns its subfolders and its decks: rename, trash, restore and purge cascade to
 * its subtree (the folder, its subfolders, trashed ones included, and the decks
 * filed under the path of each, a subfolder path without a row included, as
 * `isInSubtree` reads it) in the same transaction, so a folder and its subtree
 * are never split across states. The slug of a project is its folder path.
 */
export interface ProjectStore {
  /**
   * Creates the project last in the order, under `parent` when given, its
   * segment derived from the title when none is given. Throws
   * `ParentFolderNotLiveError` when `parent` is not live.
   */
  create: (input: ProjectInput) => Promise<Project>
  /** True if any project row (trashed included) already owns this path. */
  slugExists: (slug: string) => Promise<boolean>
  /** True if a live (not trashed) project owns this path: a deck may be filed there. */
  isLive: (slug: string) => Promise<boolean>
  /** The paths of the subfolders of this folder, trashed ones included. */
  children: (slug: string) => Promise<string[]>
  /**
   * Change a project's path, cascading to its subfolders, its decks and its
   * grants, in one transaction. Assumes `newSlug` has the same parent, is
   * validated, and that it and every renamed subfolder path are free. Old
   * `/projects/<oldSlug>` links stop resolving. Null when the project is unknown.
   */
  rename: (oldSlug: string, newSlug: string) => Promise<Project | null>
  update: (slug: string, patch: ProjectPatch) => Promise<Project | null>
  /** Live deck slugs in this project's subtree, for guards (e.g. open collab sessions). */
  liveDeckSlugs: (slug: string) => Promise<string[]>
  /** Every deck slug filed in this project's subtree, trashed ones included. */
  deckSlugs: (slug: string) => Promise<string[]>
  /** Trash the project, its live subfolders and every live deck of its subtree. */
  softDelete: (slug: string) => Promise<boolean>
  /** Restore the project and its whole subtree. Throws `ParentFolderNotLiveError` when the parent of a subfolder is not live. */
  restore: (slug: string) => Promise<boolean>
  listTrashed: () => Promise<TrashedProject[]>
  /**
   * Permanent: hard-delete a trashed project, its subfolders, its grants and the
   * trashed decks of its subtree. A live deck of the subtree, restored on its own,
   * moves to the parent folder when it is live, out of any folder otherwise.
   * False when no trashed project owns this path.
   */
  purge: (slug: string) => Promise<boolean>
}

/** A grant as the sharing panels list it. */
export interface GrantRecord {
  userId: number
  login: string
  role: DeckGrant
  /** Login of the account that shared; null once it is removed. */
  grantedBy: string | null
  createdAt: Date
  /** Invited: the person has not opened the space, or has never logged in. */
  invited: boolean
  /** Null = permanent. In the past = expired (listed for the owner, never resolved). */
  expiresAt: Date | null
}

/**
 * Grants on one scope (a deck, a project), one per (scope, user). An expired
 * grant resolves to nothing and stays listed so the owner can extend or drop it.
 * An invalid stored grant degrades to view-only.
 */
export interface GrantStore {
  get: (scope: string, userId: number) => Promise<DeckGrant | null>
  /** scope → grant, for catalog visibility in one lookup. */
  listForUser: (userId: number) => Promise<Map<string, DeckGrant>>
  /** Upserts the grant; a scope with no row yet gets one first, in the same transaction. */
  set: (scope: string, userId: number, role: DeckGrant, grantedBy: Author, expiresAt?: Date | null) => Promise<void>
  remove: (scope: string, userId: number) => Promise<void>
}

/** Per-deck grants, escalating a user beyond their global role. */
export interface DeckGrantStore extends GrantStore {
  listForDeck: (slug: string) => Promise<GrantRecord[]>
}

/** Project grants: a master key over every deck in the project. */
export interface ProjectGrantStore extends GrantStore {
  listForProject: (projectSlug: string) => Promise<GrantRecord[]>
}

/** The publications of a deck, newest first, and the markdown of one of them. */
export interface VersionHistory {
  list: (slug: string) => Promise<PublishedEntry[]>
  /** Null when the version does not exist or belongs to another deck. */
  load: (slug: string, id: number) => Promise<PublishedEntryDetail | null>
}

/** A draft snapshot without its text. */
export interface DraftSnapshotSummary {
  id: number
  /** When it was taken, in milliseconds. */
  createdAt: number
  /** Their logins; null for a removed account. */
  authors: (string | null)[]
  label: string | null
  /** Size of the markdown, in bytes. */
  bytes: number
}

export interface DraftSnapshot extends DraftSnapshotSummary {
  raw: string
}

export interface SnapshotInput {
  raw: string
  authors: Author[]
  label?: string | null
  at?: Date
  /** Whether the snapshot is the one copy of its text, which a full space takes too. */
  onlyCopy?: boolean
}

/** The draft snapshots of a deck. */
export interface SnapshotStore {
  /** The most recent snapshot, with its text, to tell whether the draft moved. */
  latest: (slug: string) => Promise<DraftSnapshot | null>
  /** Inserts a snapshot, then prunes the deck's older ones (`snapshotsToDrop`). Returns the new id; throws {@link SpaceLimitError} past `SNAPSHOT_TEXT_FACTOR` times the limit of texts. */
  add: (slug: string, input: SnapshotInput) => Promise<number>
  /** Newest first. */
  list: (slug: string) => Promise<DraftSnapshotSummary[]>
  /** Null when the snapshot does not exist or belongs to another deck. */
  load: (slug: string, id: number) => Promise<DraftSnapshot | null>
}

/**
 * Which decks reference an uploaded image. Rows are only added: a deck that once
 * referenced an image keeps its row. The deck the image was uploaded to governs
 * it, so citing an image in a second deck records the reuse without widening who
 * may open it.
 */
export interface MediaIndex {
  /**
   * Counts an image among those of the space, once, before its bytes go to the
   * storage; throws {@link SpaceLimitError} when the space lacks room for it.
   */
  reserve: (mediaName: string, bytes: number) => Promise<void>
  /** Gives back the room of these images that no deck of the space cites. The first space, which has no limit, keeps them. */
  release: (names: string[]) => Promise<void>
  /** Records the upload of these images to this deck, which then governs them. */
  record: (deckSlug: string, names: string[]) => Promise<void>
  recordFromMarkdown: (deckSlug: string, raw: string) => Promise<void>
  /** The decks whose access rules govern this image. */
  decksFor: (mediaName: string) => Promise<string[]>
}

/** A deck with a published version, and the dates the catalog shows. */
export interface PublishedDeckDates {
  slug: string
  versionId: number
  updatedAt: Date
  publishedAt: Date
  /** Last draft save; null without a draft. */
  draftSavedAt: Date | null
}

/** The reads of the catalog that span several stores. */
export interface CatalogStore {
  /** slug → number of grants on the deck, expired ones included. */
  deckGrantCounts: () => Promise<Map<string, number>>
  /** project slug → number of grants on the project, expired ones included. */
  projectGrantCounts: () => Promise<Map<string, number>>
  /** Every deck with a published version, trashed ones included. */
  publishedDecks: () => Promise<PublishedDeckDates[]>
  /** The markdown of these versions; an unknown id is left out. */
  versionTexts: (ids: number[]) => Promise<{ id: number, raw: string }[]>
}

/** A deck row as the content scripts exchange it with git and other instances. */
export interface ArchivedDeck {
  slug: string
  title: string
  status: string
  lifecycle: string
  project: string | null
  theme: string | null
  alias: string | null
  frozenBundle: string | null
  accessPasswordHash: string | null
  family: string | null
  variantLabel: string | null
  supersededBy: string | null
  managed: boolean
  trashed: boolean
  /** The markdown of the served version; null when the deck has none. */
  raw: string | null
  /** The served version; null when the deck has none. */
  publishedVersionId: number | null
}

export interface ArchivedProject {
  slug: string
  title: string
  order: number
  color: string | null
}

/** The deck columns a script may write; a column left out keeps its value. */
export type ArchivedDeckAxes = Partial<Pick<ArchivedDeck, 'title' | 'status' | 'lifecycle' | 'project' | 'theme' | 'alias' | 'frozenBundle' | 'accessPasswordHash'>>

/**
 * One write of {@link ContentArchive.apply}. `project` creates the project or
 * updates its title, order and color. `deck` creates the deck (titled by its slug
 * when `axes` has no title) or updates these columns, and marks the row managed.
 * `version` adds a published version that the deck then serves, and records the
 * images it cites in the {@link MediaIndex}. `alias` records a historical path,
 * and leaves an alias already recorded as it is.
 */
export type ArchiveWrite
  = | { kind: 'project', project: ArchivedProject }
    | { kind: 'deck', slug: string, axes: ArchivedDeckAxes }
    | {
      kind: 'version'
      slug: string
      raw: string
      /** The served version this one replaces, null for none: another one refuses every write (`PublishedVersionChangedError`). */
      replaces?: number | null
    }
    | { kind: 'alias', alias: string, slug: string }

/** A deck that arrives from another space, by its slug there. */
export interface ArrivingDeck extends Pick<ArchivedDeck, 'slug' | 'title' | 'theme' | 'family' | 'variantLabel' | 'supersededBy'> {
  /** One of the folders that arrive with it, by its path there, or a folder of the space it arrives in. */
  project: string | null
  /** The text of its published version; null when it has none. */
  published: string | null
  /** Its draft, when it holds another text than the published version. */
  draft: Uint8Array | null
  /** The images stored for it in the space it arrives in. It governs them, except those that decks cite there and that none governs. */
  images: string[]
}

/** What arrives from another space: decks and, before them, a folder followed by its subfolders. */
export interface Arrival {
  folders: { slug: string, title: string, color: string | null, icon: string | null }[]
  decks: ArrivingDeck[]
}

/** What a space holds. */
export interface SpaceUsage {
  /** Its decks, trash included. */
  decks: number
  /** The weight of its versions, snapshots and drafts. */
  textBytes: number
  /** The weight of its images, those its limit counts (`SpaceLimits.mediaLimitBytes`). */
  imageBytes: number
  /** The weight of the images left by deleted decks, whose files stay a few days. */
  releasedBytes: number
}

/**
 * The rows the archive of a space lists, and the ones the content scripts
 * exchange: `content-import` and `content-export` between the database and
 * git, `content-pull` from another instance, `freeze` for the deck it bundles.
 */
export interface ContentArchive {
  /** Every deck row, trashed ones included, by slug. */
  decks: () => Promise<ArchivedDeck[]>
  /** Every deck row, trashed ones included, by slug, without its text. */
  list: () => Promise<Pick<ArchivedDeck, 'slug' | 'trashed' | 'publishedVersionId'>[]>
  /** Every project row, trashed ones included, by order then slug. */
  projects: () => Promise<(ArchivedProject & { trashed: boolean })[]>
  /** Every historical alias, by alias. */
  aliases: () => Promise<{ alias: string, slug: string }[]>
  usage: () => Promise<SpaceUsage>
  /** Applies the writes in their order, in one transaction; `by` signs the versions, `at` dates every write. */
  apply: (writes: ArchiveWrite[], stamp: { by: Author, at: Date }) => Promise<void>
  /**
   * Adds private decks that come from another space, in one transaction. A name
   * the space knows already gets a number, a family it knows stays out of the
   * copy, and no deck nor folder of the space changes.
   * Throws {@link SpaceLimitError}, and {@link ParentFolderNotLiveError} when a
   * deck names a folder that is gone. A SQLite database refuses it: it holds a
   * single space.
   */
  add: (arrival: Arrival, stamp: { by: Author, at: Date }) => Promise<void>
}

/** A text stored with a deck: a published version or a draft snapshot. */
export interface StoredText {
  id: number
  slug: string
  raw: string
}

/** The texts and drafts of every deck, trashed ones included. */
export interface StoredContent {
  /** The theme, the alias and the frozen bundle each deck row names. */
  decks: { slug: string, theme: string | null, alias: string | null, frozenBundle: string | null }[]
  versions: StoredText[]
  snapshots: StoredText[]
  /** The Yjs state of each draft. */
  drafts: { slug: string, ydoc: Uint8Array }[]
}

/** What a rewrite writes back; a text or a draft left out keeps its value. */
export interface ContentChanges {
  themes?: { slug: string, theme: string }[]
  /** The alias and the frozen bundle of these decks, null clearing the column. */
  directory?: { slug: string, alias: string | null, frozenBundle: string | null }[]
  /** Historical aliases added to these decks; one already recorded stays as it is. */
  aliases?: { alias: string, slug: string }[]
  versions?: { id: number, raw: string }[]
  snapshots?: { id: number, raw: string }[]
  drafts?: { slug: string, ydoc: Uint8Array }[]
  /** Images these decks reference, recorded in the media index. */
  media?: { slug: string, names: string[] }[]
}

/**
 * Rewrites of the stored content: the data migrations, run once each at boot,
 * and the theme renames of `theme-rename`.
 */
export interface ContentRewrites {
  /** The names of the data migrations applied. */
  appliedMigrations: () => Promise<Set<string>>
  read: () => Promise<StoredContent>
  /**
   * Reads the stored content, then writes back what `change` returns, in one
   * transaction. With `migration`, records that data migration as applied in
   * it; with `at`, the deck rows and drafts it changes take that update date.
   */
  rewrite: <C extends ContentChanges>(change: (content: StoredContent) => C, options?: { migration?: string, at?: Date }) => Promise<C>
}

/** A personal access token as its holder lists it, without its secret. */
export interface PersonalToken {
  id: number
  userId: number
  name: string
  /** The first characters of the secret, `vgt_` included. */
  prefix: string
  scope: TokenScope
  createdAt: Date
  expiresAt: Date
  lastUsedAt: Date | null
  revokedAt: Date | null
}

/** A token found by its secret: its hash, and the login its account holds now. */
export interface HeldToken extends PersonalToken {
  tokenHash: string
  holder: { login: string, suspended: boolean, closed: boolean }
}

export interface TokenInput {
  name: string
  scope: TokenScope
  /** The SHA-256 of the secret; the secret itself is never stored. */
  tokenHash: string
  prefix: string
  expiresAt: Date
}

/** The personal access tokens of the accounts. */
export interface TokenStore {
  create: (userId: number, input: TokenInput, at: Date) => Promise<PersonalToken>
  /** The token of this hash, revoked and expired ones included; null when none. */
  findByHash: (tokenHash: string) => Promise<HeldToken | null>
  /** The tokens of an account, newest first. */
  listForUser: (userId: number) => Promise<PersonalToken[]>
  /** Revokes a token of this account. False when it has no such token, or the token was revoked already. */
  revoke: (id: number, userId: number, at: Date) => Promise<boolean>
  /** Revokes every token of the account not revoked yet; returns how many. */
  revokeAllForUser: (userId: number, at: Date) => Promise<number>
  /** Deletes a revoked or expired token of this account. False when it has no such token, or the token is still active. */
  remove: (id: number, userId: number, at: Date) => Promise<boolean>
  /** Records a use of the token. */
  touch: (id: number, at: Date) => Promise<void>
  /** account id → number of tokens neither revoked nor expired at this date; an account without one is left out. */
  activeCounts: (at: Date) => Promise<Map<number, number>>
}

export interface StoredCommentMessage {
  id: number
  threadId: number
  body: string
  authorUserId: number | null
  authorLogin: string | null
  authorName: string | null
  authorAvatarUrl: string | null
  createdAt: Date
  updatedAt: Date
  editedAt: Date | null
  deletedAt: Date | null
}

export interface StoredCommentThread {
  id: number
  deckSlug: string
  versionId: number
  versionNumber: number
  slideIndexH: number
  slideIndexV: number
  slideSlug: string | null
  slideTitle: string | null
  frameIndex: number | null
  frameKind: CommentFrameKind | null
  frameSrc: string | null
  frameLabel: string | null
  xRatio: number | null
  yRatio: number | null
  status: CommentStatus
  authorUserId: number | null
  authorLogin: string | null
  resolvedByUserId: number | null
  resolvedByLogin: string | null
  resolvedAt: Date | null
  createdAt: Date
  updatedAt: Date
  messages: StoredCommentMessage[]
}

export interface CreateCommentThreadInput {
  deckSlug: string
  versionId: number
  versionNumber: number
  slideIndexH: number
  slideIndexV: number
  slideSlug: string | null
  slideTitle: string | null
  frameIndex: number | null
  frameKind: CommentFrameKind | null
  frameSrc: string | null
  frameLabel: string | null
  xRatio: number | null
  yRatio: number | null
  body: string
  authorUserId: number
  authorLogin: string
  at: Date
}

export interface MoveCommentThreadInput {
  versionId: number
  versionNumber: number
  slideIndexH: number
  slideIndexV: number
  slideSlug: string | null
  slideTitle: string | null
  frameIndex: number | null
  frameKind: CommentFrameKind | null
  frameSrc: string | null
  frameLabel: string | null
  xRatio: number | null
  yRatio: number | null
  at: Date
}

export interface AddCommentMessageInput {
  body: string
  authorUserId: number
  authorLogin: string
  at: Date
}

/** Persistent comment threads and messages attached to published deck versions. */
export interface CommentStore {
  listForDeck: (slug: string, filter?: { status?: CommentStatus }) => Promise<StoredCommentThread[]>
  getThread: (slug: string, threadId: number) => Promise<StoredCommentThread | null>
  createThread: (input: CreateCommentThreadInput, limit: number) => Promise<{ ok: true, thread: StoredCommentThread } | { ok: false, reason: 'limit-reached' }>
  /** Sets the status of a thread. A thread that has it already keeps the account and the date of its resolution. */
  setThreadStatus: (
    slug: string,
    threadId: number,
    status: CommentStatus,
    resolvedBy: { userId: number, login: string } | null,
    at: Date,
  ) => Promise<StoredCommentThread | null>
  moveThread: (slug: string, threadId: number, input: MoveCommentThreadInput) => Promise<StoredCommentThread | null>
  addMessage: (
    slug: string,
    threadId: number,
    input: AddCommentMessageInput,
    limit: number,
  ) => Promise<{ ok: true, message: StoredCommentMessage } | { ok: false, reason: 'not-found' | 'limit-reached' }>
  editMessage: (slug: string, threadId: number, messageId: number, body: string, at: Date) => Promise<StoredCommentMessage | null>
  /**
   * Deletes a message, and the thread with its last one. A root message (`min(id)`) that has replies stays in its place,
   * without its text and its author: `message` is what stays of it.
   */
  deleteMessage: (slug: string, threadId: number, messageId: number, at: Date) => Promise<{ deletedThread: boolean, message: StoredCommentMessage | null } | null>
  /** 1-based ordinal number of `versionId` among the published versions of `slug`, or null if absent. */
  versionNumberOf: (slug: string, versionId: number) => Promise<number | null>
}

/** A space of the instance. */
export interface Space extends SpaceLimits {
  id: number
  /** The current name of the space in its addresses. */
  slug: string
  /** The title of the space. */
  name: string
  /** Whether a deck of the space may open without a named right, by its public status or its password. */
  publishes: boolean
  kind: SpaceKind
  /**
   * Why the space answers nobody: the operator suspended it, or, for a personal
   * space, the account that created it; null for an open one.
   */
  suspension: string | null
  /**
   * When an owner closed the space, or, for a personal space, when its person
   * closed the account; null for an open one. It answers nobody meanwhile.
   */
  closing: Date | null
}

/** The account cannot create this space (`openingRefusal` of `shared/spaces`). */
export class SpaceOpeningError extends Error {
  readonly reason: OpeningRefusal

  constructor(reason: OpeningRefusal) {
    super(`The account cannot create a space: ${reason}`)
    this.name = 'SpaceOpeningError'
    this.reason = reason
  }
}

/** An invitation shares a folder that the space does not have, or has in its trash. */
export class FolderMissingError extends Error {
  constructor(folder: string) {
    super(`The space has no folder ${folder}`)
    this.name = 'FolderMissingError'
  }
}

/** The account to invite was erased meanwhile: a second invitation adds it again. */
export class AccountGoneError extends Error {
  constructor(account: number) {
    super(`No account has the id ${account} any longer`)
    this.name = 'AccountGoneError'
  }
}

/** Another space has, or has had, this name. */
export class SpaceNameTakenError extends Error {
  constructor(name: string) {
    super(`The name ${name} belongs to another space`)
    this.name = 'SpaceNameTakenError'
  }
}

/** The space has had `MAX_SPACE_NAMES` names, and its owners give it no other one. */
export class SpaceNameLimitError extends Error {
  constructor(space: number) {
    super(`The space ${space} has had as many names as its owners may give it`)
    this.name = 'SpaceNameLimitError'
  }
}

/** No space takes this name (`isSpaceName` of `shared/origins/space-address.ts`). */
export class InvalidSpaceNameError extends Error {
  constructor(name: string) {
    super(`${name} is not a name a space takes: a DNS label in lower case, that no route and no service of the instance has`)
    this.name = 'InvalidSpaceNameError'
  }
}

/** The first space, which holds what the instance has once, stays open and has no limit. */
export class FirstSpaceError extends Error {
  constructor(refused: 'suspended' | 'limited' | 'closed') {
    super(`The first space of the instance cannot be ${refused}`)
    this.name = 'FirstSpaceError'
  }
}

/** The instance erased the rows of this space: nothing is written there again. */
export class ErasedSpaceError extends Error {
  /** The status h3 gives to a request that the erasure overtook, whatever its route: the one of an unknown space. */
  readonly statusCode = 404

  constructor(space: number) {
    super(`The space ${space} is erased`)
    this.name = 'ErasedSpaceError'
  }
}

/** The change would leave the space without an open owner: this account is the only one. */
export class LastOwnerError extends Error {
  constructor(account: number) {
    super(`The space has no open owner but the account ${account}`)
    this.name = 'LastOwnerError'
  }
}

/** What a refusal tells of a space that keeps an account open. */
export type NamedSpace = Pick<Space, 'id' | 'slug' | 'name'>

/** The account is the only open owner of these spaces, which it would leave without one. */
export class SoleOwnerError extends Error {
  readonly spaces: NamedSpace[]

  constructor(spaces: NamedSpace[]) {
    super(`These spaces have no other open owner: ${spaces.map(({ slug }) => slug).join(', ')}`)
    this.name = 'SoleOwnerError'
    this.spaces = spaces
  }
}

/** The operator suspended these spaces, whose owner changes nothing until it opens them again. */
export class SuspendedSpaceError extends Error {
  readonly spaces: NamedSpace[]

  constructor(spaces: NamedSpace[]) {
    super(`These spaces are suspended: ${spaces.map(({ slug }) => slug).join(', ')}`)
    this.name = 'SuspendedSpaceError'
    this.spaces = spaces
  }
}

/** The spaces of an account kept changing while it closed. */
export class SpacesChangedError extends Error {
  constructor() {
    super('The spaces of the account changed while it closed')
    this.name = 'SpacesChangedError'
  }
}

/** A write gives a deck the alias of another deck of the space. */
export class AliasTakenError extends Error {
  constructor() {
    super('Another deck of the space has this alias')
    this.name = 'AliasTakenError'
  }
}

/** A text holds a null character, which PostgreSQL does not store. */
export class NullCharacterError extends Error {
  /** The status h3 gives to the request that sent the text, whatever its route. */
  readonly statusCode = 400

  constructor() {
    super('A text holds a null character')
    this.name = 'NullCharacterError'
  }
}

/** What a space holds at most; null where it has no limit. */
export interface SpaceLimits {
  /** Its decks, and as many folders, trash included. */
  deckLimit: number | null
  /** The weight of its versions, snapshots and drafts, in bytes. */
  textLimitBytes: number | null
  /** The weight of its images. */
  mediaLimitBytes: number | null
}

/** An addition would take the decks, the folders, the texts, the images, or the images with the released ones (`stored-media`) of the space past their limit, a number of rows or of bytes. */
export class SpaceLimitError extends Error {
  readonly kind: 'decks' | 'folders' | 'texts' | 'media' | 'stored-media'
  readonly limit: number

  constructor(kind: SpaceLimitError['kind'], limit: number) {
    super(`The space reaches its limit of ${kind === 'decks' || kind === 'folders' ? `${limit} ${kind}` : `${limit} bytes of ${kind === 'texts' ? 'texts' : 'images'}`}`)
    this.name = 'SpaceLimitError'
    this.kind = kind
    this.limit = limit
  }
}

/**
 * The spaces of the instance. `create`, `open` and `rename` are the only writers
 * of the names: each writes the current name and the list of the names in one
 * transaction, and throws {@link InvalidSpaceNameError} or
 * {@link SpaceNameTakenError}.
 */
export interface SpaceStore {
  /** Every space but the erased ones, by id. */
  list: () => Promise<Space[]>
  /** The space that has, or has had, this slug, with its current one; null without one. */
  bySlug: (slug: string) => Promise<Space | null>
  /** Whether the space of this id publishes; false without one. */
  publishes: (id: number) => Promise<boolean>
  /** Adds a space without a member, which does not publish and has the limits of a team (`TEAM_LIMITS`). A SQLite database refuses it: it holds a single space. */
  create: (space: Pick<Space, 'slug' | 'name'>) => Promise<Space>
  /** What the account may still create. */
  opening: (account: number) => Promise<SpaceOpening>
  /**
   * Adds a space that the account creates and owns, with the limits of its kind,
   * in one transaction; throws {@link SpaceOpeningError}. It does not publish.
   * A SQLite database refuses it.
   */
  open: (space: Pick<Space, 'slug' | 'name' | 'kind'> & { account: number }) => Promise<Space>
  /** The kind of the space of this id. */
  kind: (id: number) => Promise<SpaceKind>
  /** Gives a space a current name, one it has had included, and a title when there is one; the earlier names stay its own. */
  rename: (id: number, slug: string, title?: string) => Promise<void>
  /**
   * Gives a space another title, and another current name when there is a
   * `slug`, for an account; returns false when the account is not an open owner
   * of it. Throws {@link SpaceNameLimitError} for a name the space has not had,
   * once it has had `MAX_SPACE_NAMES`. A SQLite database refuses it.
   */
  edit: (id: number, account: number, change: { title: string, slug?: string }) => Promise<boolean>
  /**
   * Lets a space publish, or stops it. A space that starts to publish first
   * turns each of its decks private, trash included, so that an access written
   * before opens nothing; one that publishes already keeps its decks as they
   * are. Returns whether the setting changed.
   */
  setPublishes: (id: number, publishes: boolean) => Promise<boolean>
  /** Why the space of this id is suspended, when it was closed, and whether the instance erased its rows. */
  state: (id: number) => Promise<Pick<Space, 'suspension' | 'closing'> & { erased: boolean }>
  /**
   * Closes a space for an account, and returns false when the account is not an
   * open owner of it. Throws {@link FirstSpaceError} for the first one, and
   * {@link SuspendedSpaceError}.
   */
  close: (id: number, account: number) => Promise<boolean>
  /** Opens again a space that an owner closed, as {@link SpaceStore.close} closes it. */
  reopen: (id: number, account: number) => Promise<boolean>
  /**
   * Suspends a space for a reason, or opens it again with null: the end of a
   * suspension gives its owner the whole `CLOSING_DAYS` again to reopen it.
   * Throws {@link FirstSpaceError} for the first one.
   */
  setSuspension: (id: number, reason: string | null) => Promise<void>
  /** Changes the limits given; a space past a lower one keeps what it holds. Throws {@link FirstSpaceError} for the first one. */
  setLimits: (id: number, limits: Partial<SpaceLimits>) => Promise<void>
}

/** A space whose rows the instance erased, with the number of decks it held. */
export interface ErasedSpace {
  id: number
  decks: number
}

/**
 * The end of the closed spaces and accounts, for good. The erasure of one reads
 * its conditions again in the transaction that erases it, under the locks that a
 * reopening and a suspension take, and returns null when they do not hold.
 *
 * A space goes when a person closed it before `before`, unless it is the first
 * one, it is suspended, it goes with its closed account, or none of its owners
 * is open and one of them is suspended. An account goes when its person closed
 * it before `before`, unless it is suspended, it owns a suspended space, or it
 * alone can reopen a team closed later.
 */
export interface PurgeStore {
  /** The ids of the spaces and the accounts to erase. A personal space that goes with its account is not among the spaces. */
  due: (before: Date) => Promise<{ spaces: number[], accounts: number[] }>
  /** The ids of the invited accounts to erase: they never logged in, date from before `before`, belong to no space and are not suspended. */
  dueInvitations: (before: Date) => Promise<number[]>
  /**
   * Erases every row of a space but its own, which keeps its id, its names, its
   * kind, its limits and its dates.
   */
  eraseSpace: (id: number, before: Date) => Promise<ErasedSpace | null>
  /** Erases an account as `AccountStore.remove` does, with its personal space. */
  eraseAccount: (id: number, before: Date) => Promise<{ space: ErasedSpace | null } | null>
  /** Erases an invited account; false when it stays. */
  eraseInvited: (id: number, before: Date) => Promise<boolean>
  /** The ids of the spaces whose rows were erased before `before`, and whose images remain. */
  pendingImages: (before: Date) => Promise<number[]>
  /** Records that the images of an erased space are erased too. */
  imagesErased: (id: number) => Promise<void>
  /** The ids of the spaces whose unused images may go: neither suspended nor closed, the first one excepted. */
  openSpaces: () => Promise<number[]>
  /** Gives back the room of the images uploaded before `uploadedBefore` that no deck cites, and counts those a deck cites again. */
  releaseUnused: (id: number, uploadedBefore: Date) => Promise<void>
  /**
   * Marks the images released before `releasedBefore` that no version, snapshot
   * or draft of the space holds, up to 1,000, for the caller to delete their
   * files at once; null without any, or once the space is suspended or closed. An upload of one
   * of them is refused for an hour, unless {@link imagesRemoved} ends the removal.
   */
  takeReleased: (id: number, releasedBefore: Date) => Promise<TakenImages | null>
  /** Forgets the images marked at `takenAt`, whose files are gone. */
  imagesRemoved: (id: number, takenAt: Date) => Promise<void>
}

/** The images of one removal, and its mark. */
export interface TakenImages {
  takenAt: Date
  images: { name: string, bytes: number }[]
}

/** The stores of the tables that belong to the instance (`ownership.ts`). */
export interface InstanceStores {
  accounts: AccountStore
  tokens: TokenStore
  spaces: SpaceStore
  purge: PurgeStore
}

/** The stores of the tables that belong to a space, over one database. */
export interface SpaceStores {
  content: DeckContent
  versionHistory: VersionHistory
  deckMeta: DeckMetaStore
  deckDirectory: DeckDirectory
  projectDirectory: ProjectDirectory
  projects: ProjectStore
  deckGrants: DeckGrantStore
  projectGrants: ProjectGrantStore
  members: MemberStore
  comments: CommentStore
  drafts: DraftStore
  snapshots: SnapshotStore
  mediaIndex: MediaIndex
  catalog: CatalogStore
  archive: ContentArchive
  rewrites: ContentRewrites
}
