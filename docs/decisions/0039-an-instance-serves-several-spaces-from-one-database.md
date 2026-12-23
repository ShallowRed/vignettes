---
status: proposed
date: 2026-12-23
decision-makers: Lucas Poulain
---

# 0039 An instance serves several spaces from one database

## Context and problem

How does one instance serve people and teams who each open their own space, with their decks, folders and grants? A person opens a space without asking the operator, so a new space adds no database, bucket, DNS record or deployment. The decks, drafts and grants of one space stay out of reach of the people of another.

## Considered options

- One instance per space, created when the space opens, as [0009](0009-one-instance-per-organisation.md) gives each organisation. Set aside because each space would run its own process, database and bucket, and each would start cold after a deployment.
- One database or one PostgreSQL schema per space. Set aside because each migration and each backup would run once per space, and each request would pick its database or schema.

## Decision

This decision amends [0009](0009-one-instance-per-organisation.md), the keys of the state in memory of [0004](0004-one-process-per-instance.md) and of the bucket of [0015](0015-private-bucket-served-by-the-application.md), and the freeze of [0027](0027-freezing-a-deck-in-two-gestures.md): an instance serves one or more spaces, which share its database and its bucket. The state of a space that the process keeps in memory and the keys of the bucket name their space. The queue of the readings ([0036](0036-the-server-reads-the-decks-in-a-thread.md)) has the digest of the text as its key: two spaces that hold the same text share its reading, and a space receives the reading of a text it holds already. The collaborative rooms and the images of the first space keep the names of an instance of one space, the slug of the deck and `media/<name>`, and those of another space are `<id>/<slug>` and `spaces/<id>/media/<name>`, so that a tab opened before a deployment keeps saving and no object of the bucket moves. The frozen bundles, whose keys `frozen/<bundle>/` name no space, belong to the first space, and the other spaces neither freeze a deck nor read a bundle. A space owns its memberships, decks, drafts, snapshots, versions, folders, aliases, grants, media, comments and the record of its migrations of data: each row of these tables carries the space it belongs to, and the keys that name a deck, a folder or an alias are unique within a space. The accounts belong to the instance ([0041](0041-an-account-belongs-to-the-instance-and-joins-spaces.md)). An instance created for one organisation, with its themes and components in code, is an instance with one space.

## Consequences

- A new space costs one row in the database and no deployment.
- The isolation of the spaces rests on the database, which filters the rows of a space ([0040](0040-the-database-filters-the-rows-of-a-space.md)).
- Two spaces with a deck of the same slug never share a ticket or a collaborative document, and they share a reading when the two decks have the same text.
- An instance that serves one space keeps its rooms and the objects of its bucket when it passes to several spaces.
- One backup holds every space of an instance, and restoring one space alone means copying its rows out of a restored backup.
- One process serves every space of an instance, so the load of all the spaces counts against the limit of [0004](0004-one-process-per-instance.md).
- When we add a table, we decide whether its rows belong to a space or to the instance, and we give the rows of a space their column and their policy.

## Confirmation

- The contract tests of the stores that [0040](0040-the-database-filters-the-rows-of-a-space.md) names check on two spaces that a store of one space never reaches a row of the other, in error in the CI.
- A unit test lists every table of the schema with its owner, a space or the instance, and fails while a table is missing from that list, in error in the CI.
- `test/unit/collab-rooms-in-spaces.test.ts` checks that a deck of the first space keeps its slug as the name of its room, and `test/unit/second-space.test.ts` that an image of the first space keeps its key and that a second space neither freezes a deck nor reads a frozen bundle, in error in the CI.
- The reviewer checks by hand that a key of the state in memory or of the bucket names its space, outside the first space, and that a reading has the digest of its text as its key.
