ALTER TABLE "spaces" ADD COLUMN "publishes" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- The spaces that exist publish already: each keeps its public decks.
UPDATE "spaces" SET "publishes" = true;
