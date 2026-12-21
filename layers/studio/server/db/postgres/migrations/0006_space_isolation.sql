-- A server of the previous version reads these tables while this migration runs.
-- Locking them one by one would deadlock with a transaction that holds one and
-- waits for another, and PostgreSQL may then end the migration. So it takes every
-- lock first, waits for each less than `deadlock_timeout` (1 s by default), and
-- on a timeout frees them all and tries again, for 30 seconds at least.
DO $$
BEGIN
	PERFORM set_config('lock_timeout', '500ms', true);
	FOR attempt IN 1..60 LOOP
		BEGIN
			LOCK TABLE "users", "space_members", "projects", "decks", "deck_versions", "comment_threads", "comment_messages", "deck_draft_snapshots", "deck_drafts", "deck_aliases", "deck_permissions", "project_permissions", "deck_media", "data_migrations" IN ACCESS EXCLUSIVE MODE;
			PERFORM set_config('lock_timeout', '0', true);
			RETURN;
		EXCEPTION WHEN lock_not_available THEN
			PERFORM pg_sleep(0.05);
		END;
	END LOOP;
	RAISE EXCEPTION 'The tables of the spaces stay locked by another connection.';
END
$$;--> statement-breakpoint
-- The triggers read "users"."role", so they go before it. A migration after this
-- one that reads or writes the rows of a space sets "vignettes.space" first: the
-- policies hold the owner of the tables too.
DROP TRIGGER "users_role_to_space_member" ON "users";--> statement-breakpoint
DROP TRIGGER "users_delete_space_member" ON "users";--> statement-breakpoint
DROP TRIGGER "space_member_role_to_users" ON "space_members";--> statement-breakpoint
DROP FUNCTION "users_role_to_space_member"();--> statement-breakpoint
DROP FUNCTION "users_delete_space_member"();--> statement-breakpoint
DROP FUNCTION "space_member_role_to_users"();--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "decks" DROP CONSTRAINT "decks_alias_unique";--> statement-breakpoint
ALTER TABLE "comment_messages" DROP CONSTRAINT "comment_messages_thread_id_comment_threads_id_fk";--> statement-breakpoint
ALTER TABLE "comment_threads" DROP CONSTRAINT "comment_threads_deck_slug_decks_slug_fk";--> statement-breakpoint
ALTER TABLE "comment_threads" DROP CONSTRAINT "comment_threads_version_id_deck_versions_id_fk";--> statement-breakpoint
ALTER TABLE "deck_aliases" DROP CONSTRAINT "deck_aliases_deck_slug_decks_slug_fk";--> statement-breakpoint
ALTER TABLE "deck_draft_snapshots" DROP CONSTRAINT "deck_draft_snapshots_deck_slug_decks_slug_fk";--> statement-breakpoint
ALTER TABLE "deck_drafts" DROP CONSTRAINT "deck_drafts_deck_slug_decks_slug_fk";--> statement-breakpoint
ALTER TABLE "deck_media" DROP CONSTRAINT "deck_media_deck_slug_decks_slug_fk";--> statement-breakpoint
ALTER TABLE "deck_permissions" DROP CONSTRAINT "deck_permissions_deck_slug_decks_slug_fk";--> statement-breakpoint
ALTER TABLE "deck_versions" DROP CONSTRAINT "deck_versions_deck_slug_decks_slug_fk";--> statement-breakpoint
ALTER TABLE "project_permissions" DROP CONSTRAINT "project_permissions_project_slug_projects_slug_fk";--> statement-breakpoint
DROP INDEX "data_migrations_space_name_idx";--> statement-breakpoint
DROP INDEX "deck_aliases_space_alias_idx";--> statement-breakpoint
DROP INDEX "deck_drafts_space_deck_slug_idx";--> statement-breakpoint
DROP INDEX "deck_media_space_media_deck_idx";--> statement-breakpoint
DROP INDEX "deck_permissions_space_deck_user_idx";--> statement-breakpoint
DROP INDEX "decks_space_slug_idx";--> statement-breakpoint
DROP INDEX "project_permissions_space_project_user_idx";--> statement-breakpoint
DROP INDEX "projects_space_slug_idx";--> statement-breakpoint
ALTER TABLE "deck_media" DROP CONSTRAINT "deck_media_media_name_deck_slug_pk";--> statement-breakpoint
ALTER TABLE "deck_permissions" DROP CONSTRAINT "deck_permissions_deck_slug_user_id_pk";--> statement-breakpoint
ALTER TABLE "project_permissions" DROP CONSTRAINT "project_permissions_project_slug_user_id_pk";--> statement-breakpoint
ALTER TABLE "comment_messages" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "comment_threads" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "data_migrations" DROP CONSTRAINT "data_migrations_pkey";--> statement-breakpoint
ALTER TABLE "data_migrations" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_aliases" DROP CONSTRAINT "deck_aliases_pkey";--> statement-breakpoint
ALTER TABLE "deck_aliases" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_draft_snapshots" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_drafts" DROP CONSTRAINT "deck_drafts_pkey";--> statement-breakpoint
ALTER TABLE "deck_drafts" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_media" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_permissions" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "deck_versions" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "decks" DROP CONSTRAINT "decks_pkey";--> statement-breakpoint
ALTER TABLE "decks" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "project_permissions" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "projects" DROP CONSTRAINT "projects_pkey";--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "space_members" ALTER COLUMN "space_id" SET DEFAULT nullif(current_setting('vignettes.space', true), '')::integer;--> statement-breakpoint
ALTER TABLE "data_migrations" ADD CONSTRAINT "data_migrations_space_id_name_pk" PRIMARY KEY("space_id","name");--> statement-breakpoint
ALTER TABLE "deck_aliases" ADD CONSTRAINT "deck_aliases_space_id_alias_pk" PRIMARY KEY("space_id","alias");--> statement-breakpoint
ALTER TABLE "deck_drafts" ADD CONSTRAINT "deck_drafts_space_id_deck_slug_pk" PRIMARY KEY("space_id","deck_slug");--> statement-breakpoint
ALTER TABLE "deck_media" ADD CONSTRAINT "deck_media_space_id_media_name_deck_slug_pk" PRIMARY KEY("space_id","media_name","deck_slug");--> statement-breakpoint
ALTER TABLE "deck_permissions" ADD CONSTRAINT "deck_permissions_space_id_deck_slug_user_id_pk" PRIMARY KEY("space_id","deck_slug","user_id");--> statement-breakpoint
ALTER TABLE "decks" ADD CONSTRAINT "decks_space_id_slug_pk" PRIMARY KEY("space_id","slug");--> statement-breakpoint
ALTER TABLE "project_permissions" ADD CONSTRAINT "project_permissions_space_id_project_slug_user_id_pk" PRIMARY KEY("space_id","project_slug","user_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_space_id_slug_pk" PRIMARY KEY("space_id","slug");--> statement-breakpoint
ALTER TABLE "comment_messages" ADD CONSTRAINT "comment_messages_thread_fk" FOREIGN KEY ("space_id","thread_id") REFERENCES "public"."comment_threads"("space_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comment_threads" ADD CONSTRAINT "comment_threads_space_id_deck_slug_decks_space_id_slug_fk" FOREIGN KEY ("space_id","deck_slug") REFERENCES "public"."decks"("space_id","slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comment_threads" ADD CONSTRAINT "comment_threads_version_fk" FOREIGN KEY ("space_id","version_id") REFERENCES "public"."deck_versions"("space_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_aliases" ADD CONSTRAINT "deck_aliases_space_id_deck_slug_decks_space_id_slug_fk" FOREIGN KEY ("space_id","deck_slug") REFERENCES "public"."decks"("space_id","slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_draft_snapshots" ADD CONSTRAINT "deck_draft_snapshots_space_id_deck_slug_decks_space_id_slug_fk" FOREIGN KEY ("space_id","deck_slug") REFERENCES "public"."decks"("space_id","slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_drafts" ADD CONSTRAINT "deck_drafts_space_id_deck_slug_decks_space_id_slug_fk" FOREIGN KEY ("space_id","deck_slug") REFERENCES "public"."decks"("space_id","slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_media" ADD CONSTRAINT "deck_media_space_id_deck_slug_decks_space_id_slug_fk" FOREIGN KEY ("space_id","deck_slug") REFERENCES "public"."decks"("space_id","slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_permissions" ADD CONSTRAINT "deck_permissions_space_id_deck_slug_decks_space_id_slug_fk" FOREIGN KEY ("space_id","deck_slug") REFERENCES "public"."decks"("space_id","slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_versions" ADD CONSTRAINT "deck_versions_space_id_deck_slug_decks_space_id_slug_fk" FOREIGN KEY ("space_id","deck_slug") REFERENCES "public"."decks"("space_id","slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_permissions" ADD CONSTRAINT "project_permissions_project_fk" FOREIGN KEY ("space_id","project_slug") REFERENCES "public"."projects"("space_id","slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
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
