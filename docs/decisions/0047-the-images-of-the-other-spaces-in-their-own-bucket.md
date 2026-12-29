---
status: proposed
date: 2026-12-29
decision-makers: Lucas Poulain
---

# 0047 The images of the other spaces are in their own bucket

## Context and problem

Where does an instance keep the images of the spaces that people create, so that the server can delete those of an erased space? The first bucket also holds the images of the first space, the published themes and the frozen bundles, and its key cannot delete. A permission of Scaleway covers every bucket of a project.

## Considered options

- One bucket, whose key may delete. Set aside because an error in the deletion of a space could then reach the images of the first space, the themes and the bundles.

## Decision

This decision amends the bucket of an instance in [0009](0009-one-instance-per-organisation.md), [0015](0015-private-bucket-served-by-the-application.md) and [0039](0039-an-instance-serves-several-spaces-from-one-database.md): the images of every space but the first are in a second private bucket (`NUXT_SPACES_S3_*`), in a project of its own, with a key that may delete. Their keys stay `spaces/<id>/media/<name>`, and the application serves them under the same access rules. `layers/studio/server/storage/space-images.ts` alone chooses the bucket of an image. Without this bucket, the images of these spaces are in the first one, and a PostgreSQL server refuses to start with `NUXT_SPACE_SIGNUP=1`. Two instances never share this second bucket, since the spaces of two databases have the same numbers.

## Consequences

- The key that deletes reaches the images of the created spaces alone.
- An instance where accounts create spaces has two buckets and two keys to create and to renew.
- The server reads an image in one bucket. An instance whose other spaces have images already copies them to the second bucket when it sets the variables, as [operations.md](../operations.md#create-the-bucket-of-the-spaces) says.

## Confirmation

- `test/unit/media-store.test.ts` checks the bucket and the key that each space uses, and `test/unit/production-config.test.ts` the refusals at the start, in error in the CI.
- No check reads the permissions of the two keys: we set them by hand when we create the buckets.
