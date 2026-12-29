---
status: proposed
date: 2026-12-01
decision-makers: Lucas Poulain
---

# 0025 A published frozen bundle loads its files from the static bucket under a secret path

## Context and problem

Where does the page of a frozen bundle load its files from, on an instance whose router limits the requests a container queues ([0024](0024-app-files-from-a-static-bucket.md))? A bundle page loads its stylesheets, reveal, its theme, its fonts, its images and the Storybook frames it embeds, several hundred files for a deck that shows stories. The deck may be private or semi-private, and its text must stay behind its access gate ([0015](0015-private-bucket-served-by-the-application.md)).

## Considered options

- Each file served by the container behind the access gate, as for any other bundle. Set aside because a page asks for more files at once than the router queues for one container, 50.

## Decision

This decision amends 0015 for the files a bundle page loads. Publishing a frozen bundle writes the files its page loads, and no other file, to the static bucket under a path of 128 random bits, its secret path. The page, the source of the deck and the build manifests stay in the private bucket, behind the access gate: the `/frozen` route serves the page and points its loaded files to the secret path, and never points a link `<a>` there, so the secret path never shows in the address bar. A new publication draws a new secret path and keeps the previous one for the tabs open on it; a revoking publication removes the previous one too. [operations.md](../operations.md#publish-a-frozen-bundle) gives the command. We revise this decision when a loaded file of a bundle carries the text of a deck, or when a person who lost access to a deck must lose its loaded files at once without a new publication.

## Consequences

- A person who opened a published page can read its loaded files until the second publication after it, or until a revoking publication; the text of the deck stays behind the access gate.
- The publication key writes and deletes under `frozen/` of the static bucket, and the instance never holds it.
- A publication that stops halfway leaves a pending mark: the route serves the bundle from the private bucket, and the next publication removes the paths the pending mark lists.
- A bundle without a mark, and every bundle on an instance without a static bucket, keeps the service of 0015.

## Confirmation

- `test/unit/upload-frozen.test.ts` checks the order of the writes, the files of each copy, the pending mark after a failure and the refusal of a published bundle without the publication key; `test/unit/frozen-page.test.ts` and `test/unit/frozen-route.test.ts` check the rewritten page, the links left to the container and the access gate. They run in error in the CI.
