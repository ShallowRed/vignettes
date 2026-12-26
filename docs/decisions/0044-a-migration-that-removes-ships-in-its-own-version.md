---
status: proposed
date: 2026-12-26
decision-makers: Lucas Poulain
---

# 0044 A migration that removes something ships in its own version

## Context and problem

How do we remove a column, a table or a key that the running server still uses? During a deployment, the container of the previous version serves for a short time on the schema that the new one has migrated ([0004](0004-one-process-per-instance.md)), and a draft it fails to save is lost when it stops. Going back to the previous version also needs a schema that this version reads.

## Considered options

- One version, deployed while the instance is stopped. Set aside for the migrations of the spaces, because each instance would be cut for the time of the migration, and going back would mean restoring a backup, without what people wrote since.

## Decision

A migration keeps every table, column and key that the previous version of the server reads or writes. We remove one of them in two versions: the first stops using it, and adds what replaces it when something does, and the second holds the migration that removes it. We deploy the second on an instance once the first has started there.

The migration of the second version joins `MIGRATION_STEPS` of `layers/studio/server/db/migration-steps.ts`, for each adapter. On a database that has recorded a migration, the server refuses to apply a migration of this list in the same start as the one before it, and stops with a message that names both. A new database takes every migration in one start.

## Consequences

- The previous container keeps saving the drafts during a deployment, and an instance goes back one version without restoring a backup.
- A change that removes something takes two pull requests and two deployments per instance, and the first version keeps the earlier form and the one that replaces it in step.
- When the first version holds a migration, an instance that skips it stops at boot with its schema unchanged: we deploy the first version there, then the second ([deploy-scalingo.md](../deploy-scalingo.md#migrations-and-checks-at-boot)).
- When the first version holds no migration, such as one that only stops reading a column, the server applies the removal on an instance that skipped it. We check the version that each instance runs before we deploy the second there.

## Confirmation

- `test/unit/migrations.test.ts` checks on SQLite and on PostgreSQL that a database that has recorded a migration refuses a migration of the list together with the one before it, and that a new database takes them all, in error in the CI.
- No automatic check finds a migration that removes something and is missing from `MIGRATION_STEPS`: the reviewer reads each new migration by hand.
- No automatic check tells that an instance has run a first version that holds no migration: whoever deploys the second checks it by hand.
