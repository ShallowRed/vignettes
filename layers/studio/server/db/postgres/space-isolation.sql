-- Each row of a table of a space belongs to the space of the transaction: the
-- stores set `vignettes.space` at its start (`postgresStoresInSpace`).
DROP TRIGGER "users_role_to_space_member" ON "users";--> statement-breakpoint
DROP TRIGGER "users_delete_space_member" ON "users";--> statement-breakpoint
DROP TRIGGER "space_member_role_to_users" ON "space_members";--> statement-breakpoint
DROP FUNCTION "users_role_to_space_member"();--> statement-breakpoint
DROP FUNCTION "users_delete_space_member"();--> statement-breakpoint
DROP FUNCTION "space_member_role_to_users"();--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "space_members" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "decks" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_versions" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "comment_threads" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "comment_messages" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_draft_snapshots" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_drafts" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_aliases" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_permissions" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "project_permissions" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_media" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "data_migrations" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "space_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "projects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "decks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "comment_threads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "comment_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_draft_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_drafts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_aliases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_permissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_permissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_media" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "data_migrations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "space_members" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "projects" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "decks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_versions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "comment_threads" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "comment_messages" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_draft_snapshots" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_drafts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_aliases" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_permissions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_permissions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deck_media" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "data_migrations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "space_isolation" ON "space_members" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "projects" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "decks" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "deck_versions" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "comment_threads" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "comment_messages" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "deck_draft_snapshots" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "deck_drafts" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "deck_aliases" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "deck_permissions" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "project_permissions" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "deck_media" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);--> statement-breakpoint
CREATE POLICY "space_isolation" ON "data_migrations" USING ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer) WITH CHECK ("space_id" = nullif(current_setting('vignettes.space', true), '')::integer);
