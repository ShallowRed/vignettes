CREATE TABLE `space_members` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`user_id` integer NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`space_id`, `user_id`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `spaces` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `spaces_slug_unique` ON `spaces` (`slug`);--> statement-breakpoint
ALTER TABLE `comment_messages` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
ALTER TABLE `comment_threads` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `comment_threads_space_id_idx` ON `comment_threads` (`space_id`,`id`);--> statement-breakpoint
ALTER TABLE `data_migrations` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `data_migrations_space_name_idx` ON `data_migrations` (`space_id`,`name`);--> statement-breakpoint
ALTER TABLE `deck_aliases` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `deck_aliases_space_alias_idx` ON `deck_aliases` (`space_id`,`alias`);--> statement-breakpoint
ALTER TABLE `deck_draft_snapshots` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
ALTER TABLE `deck_drafts` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `deck_drafts_space_deck_slug_idx` ON `deck_drafts` (`space_id`,`deck_slug`);--> statement-breakpoint
ALTER TABLE `deck_media` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `deck_media_space_media_deck_idx` ON `deck_media` (`space_id`,`media_name`,`deck_slug`);--> statement-breakpoint
ALTER TABLE `deck_permissions` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `deck_permissions_space_deck_user_idx` ON `deck_permissions` (`space_id`,`deck_slug`,`user_id`);--> statement-breakpoint
ALTER TABLE `deck_versions` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `deck_versions_space_id_idx` ON `deck_versions` (`space_id`,`id`);--> statement-breakpoint
ALTER TABLE `decks` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `decks_space_slug_idx` ON `decks` (`space_id`,`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `decks_space_alias_idx` ON `decks` (`space_id`,`alias`);--> statement-breakpoint
ALTER TABLE `project_permissions` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `project_permissions_space_project_user_idx` ON `project_permissions` (`space_id`,`project_slug`,`user_id`);--> statement-breakpoint
ALTER TABLE `projects` ADD `space_id` integer DEFAULT 1 NOT NULL REFERENCES spaces(id);--> statement-breakpoint
CREATE UNIQUE INDEX `projects_space_slug_idx` ON `projects` (`space_id`,`slug`);--> statement-breakpoint
INSERT INTO `spaces` (`id`, `slug`, `name`) VALUES (1, 'default', 'Default');--> statement-breakpoint
CREATE TRIGGER `spaces_single_row` BEFORE INSERT ON `spaces` WHEN EXISTS (SELECT 1 FROM `spaces`)
BEGIN
	SELECT RAISE(ABORT, 'A SQLite database holds a single space');
END;--> statement-breakpoint
INSERT INTO `space_members` (`space_id`, `user_id`, `role`) SELECT 1, `id`, `role` FROM `users`;--> statement-breakpoint
-- These triggers keep users.role and the membership of space 1 alike, for a
-- server that runs the code that reads and writes users.role.
CREATE TRIGGER `users_insert_space_member` AFTER INSERT ON `users`
BEGIN
	INSERT INTO `space_members` (`space_id`, `user_id`, `role`) VALUES (1, NEW.`id`, NEW.`role`)
	ON CONFLICT (`space_id`, `user_id`) DO UPDATE SET `role` = excluded.`role` WHERE `role` <> excluded.`role`;
END;--> statement-breakpoint
CREATE TRIGGER `users_role_to_space_member` AFTER UPDATE OF `role` ON `users`
BEGIN
	INSERT INTO `space_members` (`space_id`, `user_id`, `role`) VALUES (1, NEW.`id`, NEW.`role`)
	ON CONFLICT (`space_id`, `user_id`) DO UPDATE SET `role` = excluded.`role` WHERE `role` <> excluded.`role`;
END;--> statement-breakpoint
CREATE TRIGGER `users_delete_space_member` BEFORE DELETE ON `users`
BEGIN
	DELETE FROM `space_members` WHERE `space_id` = 1 AND `user_id` = OLD.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `space_member_insert_role_to_users` AFTER INSERT ON `space_members` WHEN NEW.`space_id` = 1
BEGIN
	UPDATE `users` SET `role` = NEW.`role` WHERE `id` = NEW.`user_id` AND `role` <> NEW.`role`;
END;--> statement-breakpoint
CREATE TRIGGER `space_member_update_role_to_users` AFTER UPDATE OF `role` ON `space_members` WHEN NEW.`space_id` = 1
BEGIN
	UPDATE `users` SET `role` = NEW.`role` WHERE `id` = NEW.`user_id` AND `role` <> NEW.`role`;
END;
