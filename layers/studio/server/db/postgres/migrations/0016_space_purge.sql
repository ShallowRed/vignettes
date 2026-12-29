ALTER TABLE "spaces" ADD COLUMN "purging_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "spaces" ADD COLUMN "purged_at" timestamp (3) with time zone;
