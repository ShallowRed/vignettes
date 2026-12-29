CREATE TABLE `space_media` (
	`space_id` integer DEFAULT 1 NOT NULL,
	`media_name` text NOT NULL,
	`bytes` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`space_id`, `media_name`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `spaces` ADD `deck_limit` integer;--> statement-breakpoint
ALTER TABLE `spaces` ADD `media_limit_bytes` integer;
