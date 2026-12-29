ALTER TABLE `spaces` ADD `kind` text DEFAULT 'team' NOT NULL;--> statement-breakpoint
ALTER TABLE `spaces` ADD `created_at` integer;--> statement-breakpoint
ALTER TABLE `spaces` ADD `created_by` integer REFERENCES users(id);--> statement-breakpoint
CREATE UNIQUE INDEX `spaces_personal_account` ON `spaces` (`created_by`) WHERE "spaces"."kind" = 'personal';--> statement-breakpoint
ALTER TABLE `users` ADD `email` text;--> statement-breakpoint
ALTER TABLE `users` ADD `spaces_created` integer DEFAULT 0 NOT NULL;
