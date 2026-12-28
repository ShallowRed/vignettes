ALTER TABLE `spaces` ADD `publishes` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- The space that exists publishes already: it keeps its public decks.
UPDATE `spaces` SET `publishes` = 1;
