import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { bigint, boolean, customType, doublePrecision, foreignKey, index, integer, json, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { SPACE_KINDS } from '../../../shared/spaces/index.ts'

/**
 * The PostgreSQL tables, with the names, columns and TypeScript keys of the
 * SQLite schema (`../sqlite/schema.ts`), which documents each of them.
 */

/** A binary column; drizzle-orm 0.45 has none for PostgreSQL. */
const bytea = customType<{ data: Uint8Array, driverData: Uint8Array }>({
  dataType: () => 'bytea',
})

/** A date to the millisecond, the precision of a JavaScript `Date`. */
const date = (name: string) => timestamp(name, { mode: 'date', withTimezone: true, precision: 3 })

/**
 * The store draws the `id` of a new account at random (`insertUser`); the
 * earlier ids are GitHub ids and the values of the identity sequence.
 */
export const users = pgTable('users', {
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  provider: text('provider').notNull().default('github'),
  providerId: text('provider_id').notNull().default(''),
  login: text('login').notNull().unique(),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  createdAt: date('created_at').notNull(),
  lastLoginAt: date('last_login_at').notNull(),
  sessionVersion: integer('session_version').notNull().default(0),
  suspensionReason: text('suspension_reason'),
  email: text('email'),
  spacesCreated: integer('spaces_created').notNull().default(0),
  closingAt: date('closing_at'),
}, table => [uniqueIndex('users_provider_identity').on(table.provider, table.providerId)])

export const spaces = pgTable('spaces', {
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  publishes: boolean('publishes').notNull().default(false),
  suspensionReason: text('suspension_reason'),
  deckLimit: integer('deck_limit'),
  textLimitBytes: bigint('text_limit_bytes', { mode: 'number' }),
  mediaLimitBytes: bigint('media_limit_bytes', { mode: 'number' }),
  kind: text('kind', { enum: SPACE_KINDS }).notNull().default('team'),
  createdAt: date('created_at'),
  createdBy: integer('created_by').references(() => users.id),
  closingAt: date('closing_at'),
  purgingAt: date('purging_at'),
  purgedAt: date('purged_at'),
}, table => [uniqueIndex('spaces_personal_account').on(table.createdBy).where(sql`${table.kind} = 'personal'`)])

export const spaceNames = pgTable('space_names', {
  name: text('name').primaryKey(),
  spaceId: integer('space_id').notNull().references(() => spaces.id),
  createdAt: date('created_at').notNull(),
})

/** The space of the transaction, the setting that the row security policies of the migrations read too. */
export const TRANSACTION_SPACE = sql`nullif(current_setting('vignettes.space', true), '')::integer`

/** The space a row belongs to: by default the one of the transaction. */
const spaceId = () => integer('space_id').notNull().default(TRANSACTION_SPACE).references(() => spaces.id)

export const decks = pgTable('decks', {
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
  family: text('family'),
  variantLabel: text('variant_label'),
  supersededBy: text('superseded_by'),
  managed: boolean('managed').notNull().default(false),
  publishedVersionId: integer('published_version_id'),
  deletedAt: date('deleted_at'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.slug] }),
  uniqueIndex('decks_space_alias_idx').on(table.spaceId, table.alias),
])

/** The deck a row belongs to, in the space of the row. */
function deckKey(table: { spaceId: AnyPgColumn, deckSlug: AnyPgColumn }) {
  return foreignKey({ columns: [table.spaceId, table.deckSlug], foreignColumns: [decks.spaceId, decks.slug] })
}

export const deckVersions = pgTable('deck_versions', {
  spaceId: spaceId(),
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  deckSlug: text('deck_slug').notNull(),
  raw: text('raw').notNull(),
  publishedBy: text('published_by').notNull(),
  publishedById: integer('published_by_id'),
  publishedAt: date('published_at').notNull(),
}, table => [
  deckKey(table),
  index('deck_versions_deck_slug_idx').on(table.deckSlug),
  uniqueIndex('deck_versions_space_id_idx').on(table.spaceId, table.id),
])

export const deckDraftSnapshots = pgTable('deck_draft_snapshots', {
  spaceId: spaceId(),
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  deckSlug: text('deck_slug').notNull(),
  raw: text('raw').notNull(),
  authors: json('authors').$type<string[]>().notNull(),
  authorIds: json('author_ids').$type<(number | null)[]>(),
  label: text('label'),
  createdAt: date('created_at').notNull(),
}, table => [
  deckKey(table),
  index('deck_draft_snapshots_deck_slug_idx').on(table.deckSlug),
])

export const deckDrafts = pgTable('deck_drafts', {
  spaceId: spaceId(),
  deckSlug: text('deck_slug').notNull(),
  ydoc: bytea('ydoc').notNull(),
  updatedAt: date('updated_at').notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.deckSlug] }),
  deckKey(table),
])

export const spaceMembers = pgTable('space_members', {
  spaceId: spaceId(),
  userId: integer('user_id').notNull().references(() => users.id),
  role: text('role').notNull(),
  /** The handle an invitation or a share named, until the account first opens a page of the space. */
  invitedAs: text('invited_as'),
}, table => [primaryKey({ columns: [table.spaceId, table.userId] })])

export const projects = pgTable('projects', {
  spaceId: spaceId(),
  slug: text('slug').notNull(),
  title: text('title').notNull(),
  order: integer('order').notNull().default(0),
  color: text('color'),
  icon: text('icon'),
  deletedAt: date('deleted_at'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.slug] }),
])

export const deckAliases = pgTable('deck_aliases', {
  spaceId: spaceId(),
  alias: text('alias').notNull(),
  deckSlug: text('deck_slug').notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.alias] }),
  deckKey(table),
])

export const deckPermissions = pgTable('deck_permissions', {
  spaceId: spaceId(),
  deckSlug: text('deck_slug').notNull(),
  userId: integer('user_id').notNull().references(() => users.id),
  role: text('role').notNull(),
  grantedBy: text('granted_by').notNull(),
  grantedById: integer('granted_by_id'),
  createdAt: date('created_at').notNull(),
  expiresAt: date('expires_at'),
}, table => [
  primaryKey({ columns: [table.spaceId, table.deckSlug, table.userId] }),
  deckKey(table),
])

export const projectPermissions = pgTable('project_permissions', {
  spaceId: spaceId(),
  projectSlug: text('project_slug').notNull(),
  userId: integer('user_id').notNull().references(() => users.id),
  role: text('role').notNull(),
  grantedBy: text('granted_by').notNull(),
  grantedById: integer('granted_by_id'),
  createdAt: date('created_at').notNull(),
  expiresAt: date('expires_at'),
}, table => [
  primaryKey({ columns: [table.spaceId, table.projectSlug, table.userId] }),
  foreignKey({ columns: [table.spaceId, table.projectSlug], foreignColumns: [projects.spaceId, projects.slug], name: 'project_permissions_project_fk' }),
])

export const deckMedia = pgTable('deck_media', {
  spaceId: spaceId(),
  mediaName: text('media_name').notNull(),
  deckSlug: text('deck_slug').notNull(),
  createdAt: date('created_at').notNull(),
  origin: boolean('origin').notNull().default(false),
}, table => [
  primaryKey({ columns: [table.spaceId, table.mediaName, table.deckSlug] }),
  deckKey(table),
])

export const spaceMedia = pgTable('space_media', {
  spaceId: spaceId(),
  mediaName: text('media_name').notNull(),
  bytes: integer('bytes').notNull(),
  createdAt: date('created_at').notNull(),
  releasedAt: date('released_at'),
  removingAt: date('removing_at'),
}, table => [
  primaryKey({ columns: [table.spaceId, table.mediaName] }),
])

export const dataMigrations = pgTable('data_migrations', {
  spaceId: spaceId(),
  name: text('name').notNull(),
  appliedAt: date('applied_at').notNull(),
}, table => [
  primaryKey({ columns: [table.spaceId, table.name] }),
])

export const personalTokens = pgTable('personal_tokens', {
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  userId: integer('user_id').notNull().references(() => users.id),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  prefix: text('prefix').notNull(),
  scope: text('scope').notNull(),
  createdAt: date('created_at').notNull(),
  expiresAt: date('expires_at').notNull(),
  lastUsedAt: date('last_used_at'),
  revokedAt: date('revoked_at'),
}, table => [index('personal_tokens_user_id_idx').on(table.userId)])

export const commentThreads = pgTable('comment_threads', {
  spaceId: spaceId(),
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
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
  xRatio: doublePrecision('x_ratio'),
  yRatio: doublePrecision('y_ratio'),
  status: text('status').notNull().default('open'),
  authorUserId: integer('author_user_id').references(() => users.id),
  authorLogin: text('author_login'),
  resolvedByUserId: integer('resolved_by_user_id').references(() => users.id),
  resolvedByLogin: text('resolved_by_login'),
  resolvedAt: date('resolved_at'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
}, table => [
  deckKey(table),
  foreignKey({ columns: [table.spaceId, table.versionId], foreignColumns: [deckVersions.spaceId, deckVersions.id], name: 'comment_threads_version_fk' }),
  index('comment_threads_deck_status_idx').on(table.deckSlug, table.status),
  index('comment_threads_deck_created_idx').on(table.deckSlug, table.createdAt),
  uniqueIndex('comment_threads_space_id_idx').on(table.spaceId, table.id),
])

export const commentMessages = pgTable('comment_messages', {
  spaceId: spaceId(),
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  threadId: integer('thread_id').notNull(),
  body: text('body').notNull(),
  authorUserId: integer('author_user_id').references(() => users.id),
  authorLogin: text('author_login'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
  editedAt: date('edited_at'),
  deletedAt: date('deleted_at'),
}, table => [
  foreignKey({ columns: [table.spaceId, table.threadId], foreignColumns: [commentThreads.spaceId, commentThreads.id], name: 'comment_messages_thread_fk' }),
  index('comment_messages_thread_id_idx').on(table.threadId, table.id),
])
