---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0007 The content of an instance is in its database, and the image holds code only

## Context and problem

Where do the decks of an instance, their published versions and their drafts live, so that people edit and publish them while the instance runs? The editor writes a draft as people type, and a publication reaches the readers at once. One build of the code serves several instances, each with its own decks.

## Considered options

- The decks as Markdown files of a git repository, copied into the image at build time, with the deck pages prerendered. Set aside because a running image cannot write its files, so the editor has nowhere to keep a draft, and each change of a deck needs a build and a deployment.

## Decision

The database of each instance holds its content: the deck rows, each published version in `deck_versions`, the draft of each deck in `deck_drafts` and its snapshots in `deck_draft_snapshots`. The editor writes the draft there, and a publication adds a version. The files a deck uses, uploaded media, published themes and frozen bundles, are in the bucket of the instance. The build and the image hold the code alone: `presentations/`, the content directory of an instance, is ignored by git and left out of the Docker build context. `presentations/<slug>.md` is an archive exported from the database, and `mise run content:push` sends a stub from it to a deployed instance through its content routes. The test decks of the acceptance kit are code: an instance that sets `NUXT_RECETTE_ENABLED=1` writes them into its database at boot from `SEED_DECKS` of `layers/studio/server/utils/recette.ts`.

## Consequences

- A change of a deck reaches the readers without a build, and the image builds without reading a secret (`.github/workflows/docker-publish.yml`).
- Every page renders per request, since it reads the database; the bundle of one deck is the only prerendered output.
- The content of an instance is its database and its bucket, and we back up both. An instance on SQLite replicates its file to object storage with Litestream (`run-app.sh`).
- A script that changes content writes to a database: a local script opens it through `openDatabaseFile()`, and a script that reaches a deployed instance goes through `/api/content/*` with its content token.

## Confirmation

- `.gitignore` and `.dockerignore` leave out `presentations/`, so neither a build from the repository, as on Scalingo, nor the Docker build reads the content directory; no test checks these two entries.
- The reviewer checks by hand that a change adds no deck to the build.
