-- The triggers read `users`.`role`, so they go before it. Each rebuilt table
-- whose id is AUTOINCREMENT takes the counter of the table it replaces, so an id
-- is never given twice.
DROP TRIGGER `users_insert_space_member`;--> statement-breakpoint
DROP TRIGGER `users_role_to_space_member`;--> statement-breakpoint
DROP TRIGGER `users_delete_space_member`;--> statement-breakpoint
DROP TRIGGER `space_member_insert_role_to_users`;--> statement-breakpoint
DROP TRIGGER `space_member_update_role_to_users`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `role`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_comment_messages` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`thread_id` integer NOT NULL,
	`body` text NOT NULL,
	`author_user_id` integer,
	`author_login` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`edited_at` integer,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`thread_id`) REFERENCES `comment_threads`(`space_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_comment_messages`("space_id", "id", "thread_id", "body", "author_user_id", "author_login", "created_at", "updated_at", "edited_at") SELECT "space_id", "id", "thread_id", "body", "author_user_id", "author_login", "created_at", "updated_at", "edited_at" FROM `comment_messages`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_comment_messages';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_comment_messages', `seq` FROM `sqlite_sequence` WHERE `name` = 'comment_messages';--> statement-breakpoint
DROP TABLE `comment_messages`;--> statement-breakpoint
ALTER TABLE `__new_comment_messages` RENAME TO `comment_messages`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `comment_messages_thread_id_idx` ON `comment_messages` (`thread_id`,`id`);--> statement-breakpoint
CREATE TABLE `__new_comment_threads` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deck_slug` text NOT NULL,
	`version_id` integer NOT NULL,
	`version_number` integer NOT NULL,
	`slide_index_h` integer NOT NULL,
	`slide_index_v` integer DEFAULT 0 NOT NULL,
	`slide_slug` text,
	`slide_title` text,
	`frame_index` integer,
	`frame_kind` text,
	`frame_src` text,
	`frame_label` text,
	`x_ratio` real,
	`y_ratio` real,
	`status` text DEFAULT 'open' NOT NULL,
	`author_user_id` integer,
	`author_login` text,
	`resolved_by_user_id` integer,
	`resolved_by_login` text,
	`resolved_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`resolved_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`deck_slug`) REFERENCES `decks`(`space_id`,`slug`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`version_id`) REFERENCES `deck_versions`(`space_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_comment_threads`("space_id", "id", "deck_slug", "version_id", "version_number", "slide_index_h", "slide_index_v", "slide_slug", "slide_title", "frame_index", "frame_kind", "frame_src", "frame_label", "x_ratio", "y_ratio", "status", "author_user_id", "author_login", "resolved_by_user_id", "resolved_by_login", "resolved_at", "created_at", "updated_at") SELECT "space_id", "id", "deck_slug", "version_id", "version_number", "slide_index_h", "slide_index_v", "slide_slug", "slide_title", "frame_index", "frame_kind", "frame_src", "frame_label", "x_ratio", "y_ratio", "status", "author_user_id", "author_login", "resolved_by_user_id", "resolved_by_login", "resolved_at", "created_at", "updated_at" FROM `comment_threads`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_comment_threads';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_comment_threads', `seq` FROM `sqlite_sequence` WHERE `name` = 'comment_threads';--> statement-breakpoint
DROP TABLE `comment_threads`;--> statement-breakpoint
ALTER TABLE `__new_comment_threads` RENAME TO `comment_threads`;--> statement-breakpoint
CREATE INDEX `comment_threads_deck_status_idx` ON `comment_threads` (`deck_slug`,`status`);--> statement-breakpoint
CREATE INDEX `comment_threads_deck_created_idx` ON `comment_threads` (`deck_slug`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `comment_threads_space_id_idx` ON `comment_threads` (`space_id`,`id`);--> statement-breakpoint
CREATE TABLE `__new_deck_aliases` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`alias` text NOT NULL,
	`deck_slug` text NOT NULL,
	PRIMARY KEY(`space_id`, `alias`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`deck_slug`) REFERENCES `decks`(`space_id`,`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_deck_aliases`("space_id", "alias", "deck_slug") SELECT "space_id", "alias", "deck_slug" FROM `deck_aliases`;--> statement-breakpoint
DROP TABLE `deck_aliases`;--> statement-breakpoint
ALTER TABLE `__new_deck_aliases` RENAME TO `deck_aliases`;--> statement-breakpoint
CREATE TABLE `__new_deck_draft_snapshots` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deck_slug` text NOT NULL,
	`raw` text NOT NULL,
	`authors` text NOT NULL,
	`label` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`deck_slug`) REFERENCES `decks`(`space_id`,`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_deck_draft_snapshots`("space_id", "id", "deck_slug", "raw", "authors", "label", "created_at") SELECT "space_id", "id", "deck_slug", "raw", "authors", "label", "created_at" FROM `deck_draft_snapshots`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_deck_draft_snapshots';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_deck_draft_snapshots', `seq` FROM `sqlite_sequence` WHERE `name` = 'deck_draft_snapshots';--> statement-breakpoint
DROP TABLE `deck_draft_snapshots`;--> statement-breakpoint
ALTER TABLE `__new_deck_draft_snapshots` RENAME TO `deck_draft_snapshots`;--> statement-breakpoint
CREATE INDEX `deck_draft_snapshots_deck_slug_idx` ON `deck_draft_snapshots` (`deck_slug`);--> statement-breakpoint
CREATE TABLE `__new_deck_drafts` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`deck_slug` text NOT NULL,
	`ydoc` blob NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`space_id`, `deck_slug`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`deck_slug`) REFERENCES `decks`(`space_id`,`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_deck_drafts`("space_id", "deck_slug", "ydoc", "updated_at") SELECT "space_id", "deck_slug", "ydoc", "updated_at" FROM `deck_drafts`;--> statement-breakpoint
DROP TABLE `deck_drafts`;--> statement-breakpoint
ALTER TABLE `__new_deck_drafts` RENAME TO `deck_drafts`;--> statement-breakpoint
CREATE TABLE `__new_deck_media` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`media_name` text NOT NULL,
	`deck_slug` text NOT NULL,
	`created_at` integer NOT NULL,
	`origin` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`space_id`, `media_name`, `deck_slug`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`deck_slug`) REFERENCES `decks`(`space_id`,`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_deck_media`("space_id", "media_name", "deck_slug", "created_at", "origin") SELECT "space_id", "media_name", "deck_slug", "created_at", "origin" FROM `deck_media`;--> statement-breakpoint
DROP TABLE `deck_media`;--> statement-breakpoint
ALTER TABLE `__new_deck_media` RENAME TO `deck_media`;--> statement-breakpoint
CREATE TABLE `__new_deck_permissions` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`deck_slug` text NOT NULL,
	`user_id` integer NOT NULL,
	`role` text NOT NULL,
	`granted_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	PRIMARY KEY(`space_id`, `deck_slug`, `user_id`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`deck_slug`) REFERENCES `decks`(`space_id`,`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_deck_permissions`("space_id", "deck_slug", "user_id", "role", "granted_by", "created_at", "expires_at") SELECT "space_id", "deck_slug", "user_id", "role", "granted_by", "created_at", "expires_at" FROM `deck_permissions`;--> statement-breakpoint
DROP TABLE `deck_permissions`;--> statement-breakpoint
ALTER TABLE `__new_deck_permissions` RENAME TO `deck_permissions`;--> statement-breakpoint
CREATE TABLE `__new_deck_versions` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`deck_slug` text NOT NULL,
	`raw` text NOT NULL,
	`published_by` text NOT NULL,
	`published_at` integer NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`deck_slug`) REFERENCES `decks`(`space_id`,`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_deck_versions`("space_id", "id", "deck_slug", "raw", "published_by", "published_at") SELECT "space_id", "id", "deck_slug", "raw", "published_by", "published_at" FROM `deck_versions`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_deck_versions';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_deck_versions', `seq` FROM `sqlite_sequence` WHERE `name` = 'deck_versions';--> statement-breakpoint
DROP TABLE `deck_versions`;--> statement-breakpoint
ALTER TABLE `__new_deck_versions` RENAME TO `deck_versions`;--> statement-breakpoint
CREATE INDEX `deck_versions_deck_slug_idx` ON `deck_versions` (`deck_slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `deck_versions_space_id_idx` ON `deck_versions` (`space_id`,`id`);--> statement-breakpoint
CREATE TABLE `__new_project_permissions` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`project_slug` text NOT NULL,
	`user_id` integer NOT NULL,
	`role` text NOT NULL,
	`granted_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	PRIMARY KEY(`space_id`, `project_slug`, `user_id`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`,`project_slug`) REFERENCES `projects`(`space_id`,`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_project_permissions`("space_id", "project_slug", "user_id", "role", "granted_by", "created_at", "expires_at") SELECT "space_id", "project_slug", "user_id", "role", "granted_by", "created_at", "expires_at" FROM `project_permissions`;--> statement-breakpoint
DROP TABLE `project_permissions`;--> statement-breakpoint
ALTER TABLE `__new_project_permissions` RENAME TO `project_permissions`;--> statement-breakpoint
CREATE TABLE `__new_data_migrations` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`name` text NOT NULL,
	`applied_at` integer NOT NULL,
	PRIMARY KEY(`space_id`, `name`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_data_migrations`("space_id", "name", "applied_at") SELECT "space_id", "name", "applied_at" FROM `data_migrations`;--> statement-breakpoint
DROP TABLE `data_migrations`;--> statement-breakpoint
ALTER TABLE `__new_data_migrations` RENAME TO `data_migrations`;--> statement-breakpoint
CREATE TABLE `__new_decks` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`slug` text NOT NULL,
	`alias` text,
	`title` text NOT NULL,
	`status` text DEFAULT 'private' NOT NULL,
	`lifecycle` text DEFAULT 'live' NOT NULL,
	`unlisted` integer DEFAULT false NOT NULL,
	`project` text,
	`theme` text,
	`access_password_hash` text,
	`frozen_bundle` text,
	`family` text,
	`variant_label` text,
	`superseded_by` text,
	`managed` integer DEFAULT false NOT NULL,
	`published_version_id` integer,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`space_id`, `slug`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_decks`("space_id", "slug", "alias", "title", "status", "lifecycle", "unlisted", "project", "theme", "access_password_hash", "frozen_bundle", "family", "variant_label", "superseded_by", "managed", "published_version_id", "deleted_at", "created_at", "updated_at") SELECT "space_id", "slug", "alias", "title", "status", "lifecycle", "unlisted", "project", "theme", "access_password_hash", "frozen_bundle", "family", "variant_label", "superseded_by", "managed", "published_version_id", "deleted_at", "created_at", "updated_at" FROM `decks`;--> statement-breakpoint
DROP TABLE `decks`;--> statement-breakpoint
ALTER TABLE `__new_decks` RENAME TO `decks`;--> statement-breakpoint
CREATE UNIQUE INDEX `decks_space_alias_idx` ON `decks` (`space_id`,`alias`);--> statement-breakpoint
CREATE TABLE `__new_projects` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`order` integer DEFAULT 0 NOT NULL,
	`color` text,
	`icon` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`space_id`, `slug`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_projects`("space_id", "slug", "title", "order", "color", "icon", "deleted_at", "created_at", "updated_at") SELECT "space_id", "slug", "title", "order", "color", "icon", "deleted_at", "created_at", "updated_at" FROM `projects`;--> statement-breakpoint
DROP TABLE `projects`;--> statement-breakpoint
ALTER TABLE `__new_projects` RENAME TO `projects`;
