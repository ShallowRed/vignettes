CREATE TABLE "space_names" (
	"name" text PRIMARY KEY NOT NULL,
	"space_id" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "space_names" ADD CONSTRAINT "space_names_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
INSERT INTO "space_names" ("name", "space_id", "created_at") SELECT "slug", "id", now() FROM "spaces";--> statement-breakpoint
-- An account reads its memberships of every space, in a transaction that sets no space.
CREATE POLICY "own_memberships" ON "space_members" FOR SELECT USING ("user_id" = nullif(current_setting('vignettes.account', true), '')::integer AND nullif(current_setting('vignettes.space', true), '') IS NULL);
