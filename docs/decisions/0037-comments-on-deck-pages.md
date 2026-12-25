---
status: proposed
date: 2026-12-25
decision-makers: Lucas Poulain
---

# 0037 We comment on deck pages with the view pass and read comments from the command line

## Context and problem

How do signed-in members of a team pin comments on slides and screens of a published deck, and let a coding agent read and resolve them from the command line, while keeping the session of the studio off the deck origin? A deck page runs on a separate registrable domain ([0003](0003-separate-deck-origin.md)) that holds no studio session cookie, and a deck evolves over several published versions whose slides move and whose screen captures change.

## Considered options

- A dedicated review page on the studio origin (`/review/<slug>`), keeping the deck origin free of authenticated write routes. Set aside because rendering the deck DOM on the studio origin exposes the studio session to a viewer opening another author's deck, while framing the deck origin adds a cross-origin bridge for pinning coordinates and splits the presentation across two links.
- Opening comments to every signed-in account that can view a public or password-protected deck. Set aside because an account invited to another folder of the same instance would read and post internal comments on a public deck.
- Allowing spatial pins on live cross-origin Storybook iframes. Set aside because the browser hides internal scroll and interactive state of a cross-origin iframe, so a pin placed after scrolling points at the wrong region on reopen.
- Read-only comment access in `@vignettes/cli`. Set aside so a coding agent can reply with a commit or option link and resolve a thread from the terminal, under the user's approval.

## Decision

This decision amends [0003](0003-separate-deck-origin.md): signed-in members read and write comments directly on deck pages (`/slides/<slug>` and `/p/<alias>` for a live deck) on the deck origin, authenticated by the deck's view pass (`__Host-view_pass`) whose account and role `getDeckActor` reads from the database at each request, with deck and folder grants checked alongside them. The studio session cookie stays off the deck origin, and personal tokens and the content token are neither read nor exempted from same-origin checks on the deck origin.

Comments belong to the explicit circle of a deck: signed-in accounts holding a global `owner` or `editor` role, or a live `viewer` or `editor` grant on the deck or its top-level folder. Anonymous visitors and signed-in accounts outside that circle receive no comment data and see no comment controls, whatever the status of the deck. A thread is flat (one root message and chronological replies) with status `open` or `resolved`. Whoever may edit the deck and the author of a thread resolve or reopen it; an author edits or deletes their own messages, and a global `owner` can delete any message. Frozen, archived, trashed and unpublished decks refuse comment writes.

Each thread records the published version (`version_id` and its ordinal number), the slide's own deduplicated slug (`ownSlideSlug`), optional `StoryFrame` anchor data (index, kind, canonical source and label) and optional relative coordinates `(xRatio, yRatio)` in `[0, 1]`. On an image `StoryFrame`, coordinates map to the natural image dimensions after accounting for `object-fit` (`cover` or `contain` on the slide, `scale-down` in the lightbox). On a live iframe `StoryFrame`, a thread attaches to the whole frame without coordinates; the database schema keeps coordinates nullable. When a newer version is published, threads follow their slide by its own slug with a version badge, and a frame pin stays visible on screen only while the frame's canonical source matches.

Personal tokens reach `GET /api/presentations/:slug/comments` with scope `read`, and `POST /api/presentations/:slug/comments/:id/replies` and `PATCH /api/presentations/:slug/comments/:id` with scope `write`, feeding `vignettes comments`, `vignettes comments reply` and `vignettes comments resolve` in `@vignettes/cli`. Creating threads, editing messages and deleting messages stay in the browser.

We revise this decision if we introduce cross-origin iframe pinning, or if comment writes on the deck origin justify moving review to a framed studio view.

## Consequences

- The studio session stays isolated on the studio origin; a script running on a deck page cannot reach editing, tokens or administration, and at worst affects comments on decks present in the browser's view pass, bounded by per-account rate limits and thread caps.
- A team shares one link per presentation for meetings, tickets and review; on a public or password-protected deck opened outside the studio, a member signs in through the studio link to receive a view pass.
- Comment bodies are stored and rendered as plain text without HTML interpretation.
- Comment persistence goes through a `CommentStore` port in SQLite and PostgreSQL (`comment_threads` and `comment_messages`), included in deck purge, account removal (clearing author and resolver identity to `null`) and `copySqliteToPostgres`.
- Deleting a root message (`min(id)`) that has replies erases its text and its author and keeps its place, so that nobody deletes the text of another account with their own; the thread keeps its own author, who may still resolve it, and goes with its last message. A frozen or archived deck redirects to its static bundle without Vue, so its comments remain readable through the API and the CLI.

## Confirmation

- `test/unit/origins.test.ts` and `test/unit/comment-routes.test.ts`, in error in the CI: comment routes are classified on both origins, `same-origin.ts` and `keepSessionActive` refuse token shortcuts on the deck origin, and access checks return 401/404 without revealing private decks.
- `test/unit/comment-access.test.ts`, `test/unit/comment-schemas.test.ts`, `test/unit/comment-anchor.test.ts` and `test/unit/comment-geometry.test.ts`, in error in the CI: pure permission matrix, input validation (iframe coordinates refusal, `isAllowedFrameSrc`, length and index bounds), vertical-stack `ownSlideSlug` anchoring and `cover`/`contain`/`scale-down` coordinate projection.
- `test/unit/comment-store.test.ts`, in error in the CI: contract suite over SQLite and PGlite, atomic thread/message caps, deck purge, account removal anonymisation and `copySqliteToPostgres`.
- `test/unit/cli-routes.test.ts`, `test/unit/cli-commands.test.ts` and `test/unit/cli-comments.test.ts`, in error in the CI: personal token routes, scopes and CLI subcommands.
- `test/e2e/comments.e2e.ts`, in error in the CI: pinning stability across viewports, sidebar toggle, mobile scroll view, lightbox, republication, HTML escaping and deck-origin view pass.
