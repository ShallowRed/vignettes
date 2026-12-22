CREATE TABLE `space_names` (
	`name` text PRIMARY KEY NOT NULL,
	`space_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `space_names` (`name`, `space_id`, `created_at`) SELECT `slug`, `id`, unixepoch() FROM `spaces`;
