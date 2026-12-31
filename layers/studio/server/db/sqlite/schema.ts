import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'
import { blob, foreignKey, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { SPACE_KINDS } from '../../../shared/spaces/index.ts'

/**
 * Identities seen at OAuth login. `id` is an internal key: historically the
 * GitHub numeric id, then an autoincrement above every id ever given, so the id
 * of a removed account is never given again. The external identity is
 * `(provider, providerId)`, kept as text because Google subs overflow JS numbers.
 * The role of an account is its membership of a space (`space_members`). For
 * Google accounts `login` is the email (GitHub logins cannot contain `@`, so
 * the namespaces cannot collide).
 * A session carries the `sessionVersion` of its login, and a session of an
 * older version is anonymous: raising it ends every session of the account.
 */
export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  provider: text('provider').notNull().default('github'),
  providerId: text('provider_id').notNull().default(''),
  login: text('login').notNull().unique(),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  lastLoginAt: integer('last_login_at', { mode: 'timestamp' }).notNull(),
  sessionVersion: integer('session_version').notNull().default(0),
  suspensionReason: text('suspension_reason'),
  /** The address the provider verified, as of the last login that gave it; null without one. */
  email: text('email'),
  /** How many spaces the account has created, the closed ones included. */
  spacesCreated: integer('spaces_created').notNull().default(0),
  /** When the person closed the account, which closes its personal space too (`closingEnd`); null for an open one. */
  closingAt: integer('closing_at', { mode: 'timestamp' }),
}, table => [uniqueIndex('users_provider_identity').on(table.provider, table.providerId)])

/**
 * The spaces of the instance; each row of a table of a space names its space.
 * `slug` is a DNS label. `publishes` lets a deck open without a named right, by
 * its public status or its password; the operator sets it. A trigger of the
 * migration refuses a second space.
 */
export const spaces = sqliteTable('spaces', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  publishes: integer('publishes', { mode: 'boolean' }).notNull().default(false),
  suspensionReason: text('suspension_reason'),
  /** The most decks the space holds, trash included; null without a limit. */
  deckLimit: integer('deck_limit'),
  /** The most bytes its images weigh; null without a limit. */
  mediaLimitBytes: integer('media_limit_bytes'),
  /** The weight of its texts. */
  textLimitBytes: integer('text_limit_bytes'),
  /** Whether the space is of one person, its only writer, or of a team. */
  kind: text('kind', { enum: SPACE_KINDS }).notNull().default('team'),
  /** When a person created the space; null for a space of the migrations or of the operator. */
  createdAt: integer('created_at', { mode: 'timestamp' }),
  /** The account that created the space, one personal space at most; null when none did, or once it is removed. */
  createdBy: integer('created_by').references(() => users.id),
  /** When an owner closed the space (`closingEnd`); null for an open one. */
  closingAt: integer('closing_at', { mode: 'timestamp' }),
  /** When the instance erased the rows of the space, whose images stay `MEDIA_KEPT_DAYS` longer. */
  purgingAt: integer('purging_at', { mode: 'timestamp' }),
  /** When it erased the images too. */
  purgedAt: integer('purged_at', { mode: 'timestamp' }),
}, table => [uniqueIndex('spaces_personal_account').on(table.createdBy).where(sql`${table.kind} = 'personal'`)])

/**
 * Every name a space has had, its current one (`spaces.slug`) included. A name
 * stays with its space: no row is removed, so no other space takes it.
 */
export const spaceNames = sqliteTable('space_names', {
  name: text('name').primaryKey(),
  spaceId: integer('space_id').notNull().references(() => spaces.id),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
})

/** The space a row belongs to: the column of each table of a space. */
const spaceId = () => integer('space_id').notNull().default(1).references(() => spaces.id)

/**
 * Deck identity + catalog/access axes. The published markdown itself lives in
 * `deckVersions` (immutable rows); `publishedVersionId` points at the one being
 * served. `status` defaults closed — a deck with no explicit status is private.
 */
export const decks = sqliteTable('decks', {
  spaceId: spaceId(),
  slug: text('slug').notNull(),
  alias: text('alias'),
  title: text('title').notNull(),
  status: text('status').notNull().default('private'),
  lifecycle: text('lifecycle').notNull().default('live'),
  project: text('project'),
  theme: text('theme'),
  accessPasswordHash: text('access_password_hash'),
  frozenBundle: text('frozen_bundle'),
  /** Decks sharing a family are variants of one presentation (a language, a format), shown as one card. A family is this free text, with no row of its own; `shared/presentations/family.ts` keeps it inside one folder. */
  family: text('family'),
  /** What sets this deck apart within its family: `FR`, `EN`, `Vidéo`. */
  variantLabel: text('variant_label'),
  /** The deck that replaces this one; the folder lists it among the former versions. */
  supersededBy: text('superseded_by'),
  /** True once a publish or an admin edit made this row the metadata truth; plain draft anchors stay false. */
  managed: integer('managed', { mode: 'boolean' }).notNull().default(false),
  publishedVersionId: integer('published_version_id'),
  /** Non-null once trashed: soft-deleted, hidden everywhere but restorable. */
  deletedAt: integer('deleted_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.slug] }),
  uniqueIndex('decks_space_alias_idx').on(table.spaceId, table.alias),
])

/** The deck a row belongs to, in the space of the row. */
function deckKey(table: { spaceId: AnySQLiteColumn, deckSlug: AnySQLiteColumn }) {
  return foreignKey({ columns: [table.spaceId, table.deckSlug], foreignColumns: [decks.spaceId, decks.slug] })
}

/**
 * One immutable row per publish: the history of a deck. Restoring a version
 * copies its markdown into the draft, which is then published again, so the
 * history stays append-only.
 */
export const deckVersions = sqliteTable('deck_versions', {
  spaceId: spaceId(),
  id: integer('id').primaryKey({ autoIncrement: true }),
  deckSlug: text('deck_slug').notNull(),
  raw: text('raw').notNull(),
  publishedBy: text('published_by').notNull(),
  publishedById: integer('published_by_id'),
  publishedAt: integer('published_at', { mode: 'timestamp' }).notNull(),
}, table => [
  deckKey(table),
  index('deck_versions_deck_slug_idx').on(table.deckSlug),
  uniqueIndex('deck_versions_space_id_idx').on(table.spaceId, table.id),
])

/**
 * The draft as it was at some moment: taken while people edit (at most one
 * every few minutes, plus one when the last editor leaves), on a solo save,
 * before a restore, and on demand with a label. Pruned by `snapshotsToDrop`,
 * except the labelled ones.
 */
export const deckDraftSnapshots = sqliteTable('deck_draft_snapshots', {
  spaceId: spaceId(),
  id: integer('id').primaryKey({ autoIncrement: true }),
  deckSlug: text('deck_slug').notNull(),
  raw: text('raw').notNull(),
  /** Logins of the accounts that edited since the previous snapshot. */
  authors: text('authors', { mode: 'json' }).$type<string[]>().notNull(),
  authorIds: text('author_ids', { mode: 'json' }).$type<(number | null)[]>(),
  label: text('label'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
}, table => [
  deckKey(table),
  index('deck_draft_snapshots_deck_slug_idx').on(table.deckSlug),
])

/** Live collaborative state: the Y.Doc binary (encodeStateAsUpdate), debounced. */
export const deckDrafts = sqliteTable('deck_drafts', {
  spaceId: spaceId(),
  deckSlug: text('deck_slug').notNull(),
  ydoc: blob('ydoc', { mode: 'buffer' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.deckSlug] }),
  deckKey(table),
])

/** The role of an account in a space: `owner`, `editor` or `viewer`. */
export const spaceMembers = sqliteTable('space_members', {
  spaceId: spaceId(),
  userId: integer('user_id').notNull().references(() => users.id),
  role: text('role').notNull(),
  /** The handle an invitation or a share named, until the account first opens a page of the space. */
  invitedAs: text('invited_as'),
}, table => [primaryKey({ columns: [table.spaceId, table.userId] })])

/** Catalog grouping axis (absorbs projects.yml). */
export const projects = sqliteTable('projects', {
  spaceId: spaceId(),
  slug: text('slug').notNull(),
  title: text('title').notNull(),
  order: integer('order').notNull().default(0),
  color: text('color'),
  /** Lucide icon name (bare, no prefix); null = the default folder icon. */
  icon: text('icon'),
  /** Non-null once trashed: soft-deleted with its decks, restorable as a whole. */
  deletedAt: integer('deleted_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.slug] }),
])

/** Historical paths redirected to a deck; the canonical alias stays on `decks.alias`. */
export const deckAliases = sqliteTable('deck_aliases', {
  spaceId: spaceId(),
  alias: text('alias').notNull(),
  deckSlug: text('deck_slug').notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.alias] }),
  deckKey(table),
])

/** Per-deck grant escalating a user beyond their global role ('editor' | 'viewer'). */
export const deckPermissions = sqliteTable('deck_permissions', {
  spaceId: spaceId(),
  deckSlug: text('deck_slug').notNull(),
  userId: integer('user_id').notNull().references(() => users.id),
  role: text('role').notNull(),
  grantedBy: text('granted_by').notNull(),
  grantedById: integer('granted_by_id'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  /** Null = no expiry. Past = the grant no longer resolves (kept listed for the owner). */
  expiresAt: integer('expires_at', { mode: 'timestamp' }),
}, table => [
  primaryKey({ columns: [table.spaceId, table.deckSlug, table.userId] }),
  deckKey(table),
])

/**
 * Project-scoped grant: a master key over every deck in the project (private ones
 * included). Folded with any per-deck grant at resolution — the stronger wins.
 */
export const projectPermissions = sqliteTable('project_permissions', {
  spaceId: spaceId(),
  projectSlug: text('project_slug').notNull(),
  userId: integer('user_id').notNull().references(() => users.id),
  role: text('role').notNull(),
  grantedBy: text('granted_by').notNull(),
  grantedById: integer('granted_by_id'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  /** Null = no expiry. Past = the grant no longer resolves (kept listed for the owner). */
  expiresAt: integer('expires_at', { mode: 'timestamp' }),
}, table => [
  primaryKey({ columns: [table.spaceId, table.projectSlug, table.userId] }),
  foreignKey({ columns: [table.spaceId, table.projectSlug], foreignColumns: [projects.spaceId, projects.slug], name: 'project_permissions_project_fk' }),
])

/**
 * Which decks reference an uploaded image. `/media/<name>` is served with the
 * visibility of the deck it was uploaded to; the other rows record the reuse
 * without widening the access. Rows are removed only when the deck is purged.
 */
export const deckMedia = sqliteTable('deck_media', {
  spaceId: spaceId(),
  mediaName: text('media_name').notNull(),
  deckSlug: text('deck_slug').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  /** True on the deck the image was uploaded to, the one whose access rules it follows. */
  origin: integer('origin', { mode: 'boolean' }).notNull().default(false),
}, table => [
  primaryKey({ columns: [table.spaceId, table.mediaName, table.deckSlug] }),
  deckKey(table),
])

/** The images uploaded to a space, each once whatever the decks that cite it, with their weight. */
export const spaceMedia = sqliteTable('space_media', {
  spaceId: spaceId(),
  mediaName: text('media_name').notNull(),
  bytes: integer('bytes').notNull(),
  /** The last upload of the image on PostgreSQL, the first one on SQLite. */
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  /** When the last deck that cited the image was deleted: its file stays `MEDIA_KEPT_DAYS` longer. */
  releasedAt: integer('released_at', { mode: 'timestamp' }),
  /** When the server started to delete the file of the image; empty outside of a removal. */
  removingAt: integer('removing_at', { mode: 'timestamp' }),
}, table => [
  primaryKey({ columns: [table.spaceId, table.mediaName] }),
])

/** One row per data migration run at boot, so a rewrite of the content applies once. */
export const dataMigrations = sqliteTable('data_migrations', {
  spaceId: spaceId(),
  name: text('name').notNull(),
  appliedAt: integer('applied_at', { mode: 'timestamp' }).notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.name] }),
])

/**
 * Personal access tokens: an account's secret for the command line and the
 * scripts, acting with the account's rights. The secret itself is never stored:
 * `tokenHash` is its SHA-256, and `prefix` its first characters, shown in the
 * lists and the logs. A revoked or expired token stays listed until its holder
 * removes it.
 */
export const personalTokens = sqliteTable('personal_tokens', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  prefix: text('prefix').notNull(),
  /** `read` or `write`. */
  scope: text('scope').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  lastUsedAt: integer('last_used_at', { mode: 'timestamp' }),
  revokedAt: integer('revoked_at', { mode: 'timestamp' }),
}, table => [index('personal_tokens_user_id_idx').on(table.userId)])

/**
 * Comment threads pinned to a published version of a deck, a slide and
 * optionally a `StoryFrame` and normalized coordinates. Account removal clears
 * author and resolver references to `null` while keeping the thread history.
 */
export const commentThreads = sqliteTable('comment_threads', {
  spaceId: spaceId(),
  id: integer('id').primaryKey({ autoIncrement: true }),
  deckSlug: text('deck_slug').notNull(),
  versionId: integer('version_id').notNull(),
  versionNumber: integer('version_number').notNull(),
  slideIndexH: integer('slide_index_h').notNull(),
  slideIndexV: integer('slide_index_v').notNull().default(0),
  slideSlug: text('slide_slug'),
  slideTitle: text('slide_title'),
  frameIndex: integer('frame_index'),
  frameKind: text('frame_kind'),
  frameSrc: text('frame_src'),
  frameLabel: text('frame_label'),
  xRatio: real('x_ratio'),
  yRatio: real('y_ratio'),
  status: text('status').notNull().default('open'),
  authorUserId: integer('author_user_id').references(() => users.id),
  authorLogin: text('author_login'),
  resolvedByUserId: integer('resolved_by_user_id').references(() => users.id),
  resolvedByLogin: text('resolved_by_login'),
  resolvedAt: integer('resolved_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, table => [
  deckKey(table),
  foreignKey({ columns: [table.spaceId, table.versionId], foreignColumns: [deckVersions.spaceId, deckVersions.id], name: 'comment_threads_version_fk' }),
  index('comment_threads_deck_status_idx').on(table.deckSlug, table.status),
  index('comment_threads_deck_created_idx').on(table.deckSlug, table.createdAt),
  uniqueIndex('comment_threads_space_id_idx').on(table.spaceId, table.id),
])

/** Flat chronological messages of a comment thread; `min(id)` is the root message, which stays without its text and author once deleted under replies. */
export const commentMessages = sqliteTable('comment_messages', {
  spaceId: spaceId(),
  id: integer('id').primaryKey({ autoIncrement: true }),
  threadId: integer('thread_id').notNull(),
  body: text('body').notNull(),
  authorUserId: integer('author_user_id').references(() => users.id),
  authorLogin: text('author_login'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  editedAt: integer('edited_at', { mode: 'timestamp' }),
  deletedAt: integer('deleted_at', { mode: 'timestamp' }),
}, table => [
  foreignKey({ columns: [table.spaceId, table.threadId], foreignColumns: [commentThreads.spaceId, commentThreads.id], name: 'comment_messages_thread_fk' }),
  index('comment_messages_thread_id_idx').on(table.threadId, table.id),
])
