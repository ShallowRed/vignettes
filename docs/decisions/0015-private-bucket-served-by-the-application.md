---
status: proposed
date: 2026-12-26
decision-makers: Lucas Poulain
---

# 0015 The bucket is private, and the application serves its files

## Context and problem

How does a reader reach the files that an instance keeps in its bucket, uploaded media, frozen bundles and published themes, when some of them belong to a private deck? A private or semi-private deck opens only to the people that [access-matrix.md](../access-matrix.md) names, and an image it cites or the bundle it was frozen to must not open to anyone else. The bucket is S3-compatible, and another provider changes its endpoint, its region and its keys.

## Considered options

- A bucket whose objects are public, read by the browser through a CDN. Set aside because a public object opens to anyone who has its address, whatever the status of its deck.

## Decision

The bucket of an instance is private, and the application reads its objects with its own keys (`NUXT_FROZEN_S3_*`, through `makeS3Client` of `layers/studio/server/utils/s3-client.ts`) and serves them itself. [0039](0039-an-instance-serves-several-spaces-from-one-database.md) amends this decision: the spaces of an instance share its bucket, and the key of an uploaded image names its space, outside the first space. A route that serves the file of a deck decides its access from that deck before it reads a byte:

- `/media/<hash>.<ext>` (`server/routes/media/[...path].ts`) serves an uploaded image as soon as one deck that cites it opens to the visitor (`decideMediaAccess` of `server/utils/access.ts`), and answers 404 otherwise; `/images/**` of the content directory follows the same rule (`serveDeckAsset` of `server/utils/deck-assets.ts`).
- `/frozen/<name>/…` (`server/routes/frozen/[...path].ts`) resolves the name to its deck and calls `gateDeckAccess` on that deck, which answers as a refused read of the deck does: 401 to an anonymous visitor or without the password, 404 to a signed-in account.
- `/themes/**`, `/backgrounds/**` and `/pictograms/**` serve the files of the themes to anyone, since a stylesheet and the images it names load without a session.

Without bucket keys, the same routes read local folders: `.media/`, `.frozen/`, `.themes/`, and the content directory (`NUXT_CONTENT_DIR`) for its own files.

## Consequences

- A private deck can be frozen and can cite uploaded images, and its files open only to the people who open the deck, except the files a published bundle page loads, which a secret path opens ([0025](0025-published-bundle-files-under-a-secret-path.md)).
- Every file of the bucket goes through the process of the instance ([0004](0004-one-process-per-instance.md)), which reads it from the bucket at each request. A shared cache keeps the file of a deck only when that deck, or every deck that cites the image, is public (`Cache-Control: public`).
- A refused image answers 404, the answer of an image that no deck cites, so that a visitor cannot tell which images exist.
- We serve the files of public decks from a public bucket through a CDN if passing them through the process slows the instance down; the files of the other decks stay behind their routes.
- A new kind of file in the bucket comes with a route that decides its access, and its tests.

## Confirmation

- `test/unit/media-access.test.ts` checks that `decideMediaAccess` refuses an image of a private deck, of a semi-private deck without its password and of no deck, and that the `/media/**` route answers 404 then; `test/unit/frozen-route.test.ts` checks that a bundle closes with its deck and that a name is gated on the deck whose bundle it reads. Both run in error in the CI.
- No check reads whether the bucket of an instance is private: we create it private when we deploy the instance, following the guide of its platform ([deploy-scalingo.md](../deploy-scalingo.md)).
