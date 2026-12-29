CREATE TABLE "space_media" (
	"space_id" integer DEFAULT nullif(current_setting('vignettes.space', true), '')::integer NOT NULL,
	"media_name" text NOT NULL,
	"bytes" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "space_media_space_id_media_name_pk" PRIMARY KEY("space_id","media_name")
);
--> statement-breakpoint
ALTER TABLE "spaces" ADD COLUMN "deck_limit" integer;--> statement-breakpoint
ALTER TABLE "spaces" ADD COLUMN "media_limit_bytes" bigint;--> statement-breakpoint
ALTER TABLE "space_media" ADD CONSTRAINT "space_media_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_media" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "space_media" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "space_isolation" ON "space_media" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);
