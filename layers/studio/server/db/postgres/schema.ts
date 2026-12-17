import { boolean, customType, doublePrecision, index, integer, json, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'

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

export const decks = pgTable('decks', {
  slug: text('slug').primaryKey(),
  alias: text('alias').unique(),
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
})

export const deckVersions = pgTable('deck_versions', {
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  deckSlug: text('deck_slug').notNull().references(() => decks.slug),
  raw: text('raw').notNull(),
  publishedBy: text('published_by').notNull(),
  publishedAt: date('published_at').notNull(),
}, table => [index('deck_versions_deck_slug_idx').on(table.deckSlug)])

export const deckDraftSnapshots = pgTable('deck_draft_snapshots', {
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  deckSlug: text('deck_slug').notNull().references(() => decks.slug),
  raw: text('raw').notNull(),
  authors: json('authors').$type<string[]>().notNull(),
  label: text('label'),
  createdAt: date('created_at').notNull(),
}, table => [index('deck_draft_snapshots_deck_slug_idx').on(table.deckSlug)])

export const deckDrafts = pgTable('deck_drafts', {
  deckSlug: text('deck_slug').primaryKey().references(() => decks.slug),
  ydoc: bytea('ydoc').notNull(),
  updatedAt: date('updated_at').notNull(),
})

/**
 * `id` takes the next value of its identity sequence, which only grows, as the
 * SQLite `AUTOINCREMENT`: an id is never given twice, historical GitHub ids
 * included.
 */
export const users = pgTable('users', {
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  provider: text('provider').notNull().default('github'),
  providerId: text('provider_id').notNull().default(''),
  login: text('login').notNull().unique(),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  role: text('role').notNull().default('viewer'),
  createdAt: date('created_at').notNull(),
  lastLoginAt: date('last_login_at').notNull(),
  sessionVersion: integer('session_version').notNull().default(0),
}, table => [uniqueIndex('users_provider_identity').on(table.provider, table.providerId)])

export const projects = pgTable('projects', {
  slug: text('slug').primaryKey(),
  title: text('title').notNull(),
  order: integer('order').notNull().default(0),
  color: text('color'),
  icon: text('icon'),
  deletedAt: date('deleted_at'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
})

export const deckAliases = pgTable('deck_aliases', {
  alias: text('alias').primaryKey(),
  deckSlug: text('deck_slug').notNull().references(() => decks.slug),
})

export const deckPermissions = pgTable('deck_permissions', {
  deckSlug: text('deck_slug').notNull().references(() => decks.slug),
  userId: integer('user_id').notNull().references(() => users.id),
  role: text('role').notNull(),
  grantedBy: text('granted_by').notNull(),
  createdAt: date('created_at').notNull(),
  expiresAt: date('expires_at'),
}, table => [primaryKey({ columns: [table.deckSlug, table.userId] })])

export const projectPermissions = pgTable('project_permissions', {
  projectSlug: text('project_slug').notNull().references(() => projects.slug),
  userId: integer('user_id').notNull().references(() => users.id),
  role: text('role').notNull(),
  grantedBy: text('granted_by').notNull(),
  createdAt: date('created_at').notNull(),
  expiresAt: date('expires_at'),
}, table => [primaryKey({ columns: [table.projectSlug, table.userId] })])

export const deckMedia = pgTable('deck_media', {
  mediaName: text('media_name').notNull(),
  deckSlug: text('deck_slug').notNull().references(() => decks.slug),
  createdAt: date('created_at').notNull(),
  origin: boolean('origin').notNull().default(false),
}, table => [primaryKey({ columns: [table.mediaName, table.deckSlug] })])

export const dataMigrations = pgTable('data_migrations', {
  name: text('name').primaryKey(),
  appliedAt: date('applied_at').notNull(),
})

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
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  deckSlug: text('deck_slug').notNull().references(() => decks.slug),
  versionId: integer('version_id').notNull().references(() => deckVersions.id),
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
  index('comment_threads_deck_status_idx').on(table.deckSlug, table.status),
  index('comment_threads_deck_created_idx').on(table.deckSlug, table.createdAt),
])

export const commentMessages = pgTable('comment_messages', {
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  threadId: integer('thread_id').notNull().references(() => commentThreads.id),
  body: text('body').notNull(),
  authorUserId: integer('author_user_id').references(() => users.id),
  authorLogin: text('author_login'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
  editedAt: date('edited_at'),
}, table => [index('comment_messages_thread_id_idx').on(table.threadId, table.id)])
