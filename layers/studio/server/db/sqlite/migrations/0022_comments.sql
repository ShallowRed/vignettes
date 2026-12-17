CREATE TABLE `comment_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`thread_id` integer NOT NULL,
	`body` text NOT NULL,
	`author_user_id` integer,
	`author_login` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`edited_at` integer,
	FOREIGN KEY (`thread_id`) REFERENCES `comment_threads`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `comment_messages_thread_id_idx` ON `comment_messages` (`thread_id`,`id`);--> statement-breakpoint
CREATE TABLE `comment_threads` (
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
	FOREIGN KEY (`deck_slug`) REFERENCES `decks`(`slug`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`version_id`) REFERENCES `deck_versions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`resolved_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `comment_threads_deck_status_idx` ON `comment_threads` (`deck_slug`,`status`);--> statement-breakpoint
CREATE INDEX `comment_threads_deck_created_idx` ON `comment_threads` (`deck_slug`,`created_at`);