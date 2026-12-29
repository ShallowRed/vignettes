ALTER TABLE `deck_draft_snapshots` ADD `author_ids` text;--> statement-breakpoint
ALTER TABLE `deck_permissions` ADD `granted_by_id` integer;--> statement-breakpoint
ALTER TABLE `deck_versions` ADD `published_by_id` integer;--> statement-breakpoint
ALTER TABLE `project_permissions` ADD `granted_by_id` integer;--> statement-breakpoint
-- The id of the account that has the login today. `TECHNICAL_AUTHORS` names the
-- authors without an account, even when an account has such a login.
UPDATE `deck_versions` SET `published_by_id` = (SELECT `users`.`id` FROM `users` WHERE `users`.`login` = `published_by`) WHERE `published_by` NOT IN ('content-import', 'content-pull', 'content-push', 'content-token', 'freeze', 'recette', 'unknown');--> statement-breakpoint
UPDATE `deck_permissions` SET `granted_by_id` = (SELECT `users`.`id` FROM `users` WHERE `users`.`login` = `granted_by`) WHERE `granted_by` NOT IN ('content-import', 'content-pull', 'content-push', 'content-token', 'freeze', 'recette', 'unknown');--> statement-breakpoint
UPDATE `project_permissions` SET `granted_by_id` = (SELECT `users`.`id` FROM `users` WHERE `users`.`login` = `granted_by`) WHERE `granted_by` NOT IN ('content-import', 'content-pull', 'content-push', 'content-token', 'freeze', 'recette', 'unknown');--> statement-breakpoint
UPDATE `deck_draft_snapshots` SET `author_ids` = (SELECT json_group_array(`id`) FROM (SELECT `users`.`id` AS `id` FROM json_each(`deck_draft_snapshots`.`authors`) AS author LEFT JOIN `users` ON `users`.`login` = author.`value` AND author.`value` NOT IN ('content-import', 'content-pull', 'content-push', 'content-token', 'freeze', 'recette', 'unknown') ORDER BY author.`key`));
