DROP TRIGGER `users_insert_space_member`;--> statement-breakpoint
DROP TRIGGER `users_role_to_space_member`;--> statement-breakpoint
DROP TRIGGER `users_delete_space_member`;--> statement-breakpoint
DROP TRIGGER `space_member_insert_role_to_users`;--> statement-breakpoint
DROP TRIGGER `space_member_update_role_to_users`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `role`;
