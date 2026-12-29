-- Takes every lock first, as 0006_space_isolation.sql explains. drizzle applies the
-- pending migrations in one transaction: "spaces" is here for the ones after this one.
DO $$
BEGIN
	PERFORM set_config('lock_timeout', '500ms', true);
	FOR attempt IN 1..60 LOOP
		BEGIN
			LOCK TABLE "spaces", "deck_versions", "deck_draft_snapshots", "deck_permissions", "project_permissions" IN ACCESS EXCLUSIVE MODE;
			PERFORM set_config('lock_timeout', '0', true);
			RETURN;
		EXCEPTION WHEN lock_not_available THEN
			PERFORM pg_sleep(0.05);
		END;
	END LOOP;
	RAISE EXCEPTION 'The tables of the authors stay locked by another connection.';
END
$$;--> statement-breakpoint
ALTER TABLE "deck_draft_snapshots" ADD COLUMN "author_ids" json;--> statement-breakpoint
ALTER TABLE "deck_permissions" ADD COLUMN "granted_by_id" integer;--> statement-breakpoint
ALTER TABLE "deck_versions" ADD COLUMN "published_by_id" integer;--> statement-breakpoint
ALTER TABLE "project_permissions" ADD COLUMN "granted_by_id" integer;--> statement-breakpoint
-- The id of the account that has the login today, in each space in turn, since the
-- policies show the rows of one. `TECHNICAL_AUTHORS` names the authors without an
-- account, even when an account has such a login.
DO $$
DECLARE
	space integer;
	technical CONSTANT text[] := ARRAY['content-import', 'content-pull', 'content-push', 'content-token', 'freeze', 'recette', 'unknown'];
BEGIN
	FOR space IN SELECT "id" FROM "spaces" ORDER BY "id" LOOP
		PERFORM set_config('vignettes.space', space::text, true);
		UPDATE "deck_versions" SET "published_by_id" = "users"."id" FROM "users" WHERE "users"."login" = "published_by" AND "published_by" <> ALL (technical);
		UPDATE "deck_permissions" SET "granted_by_id" = "users"."id" FROM "users" WHERE "users"."login" = "granted_by" AND "granted_by" <> ALL (technical);
		UPDATE "project_permissions" SET "granted_by_id" = "users"."id" FROM "users" WHERE "users"."login" = "granted_by" AND "granted_by" <> ALL (technical);
		UPDATE "deck_draft_snapshots" SET "author_ids" = (
			SELECT coalesce(json_agg("users"."id" ORDER BY author.place), '[]'::json)
			FROM json_array_elements_text("authors") WITH ORDINALITY AS author("login", place)
			LEFT JOIN "users" ON "users"."login" = author."login" AND author."login" <> ALL (technical)
		);
	END LOOP;
	PERFORM set_config('vignettes.space', '', true);
END
$$;
