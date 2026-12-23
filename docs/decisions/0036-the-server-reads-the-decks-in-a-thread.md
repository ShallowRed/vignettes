---
status: proposed
date: 2026-12-15
decision-makers: Lucas Poulain
---

# 0036 The server reads the decks in a thread

## Context and problem

Which part of the server reads the Markdown of a deck for its page? MDC and Shiki read it in a time and a memory that depend on the text: some texts of a few kilobytes take more than ten seconds, and others under the length limit exhaust the memory. The server of an instance is one process ([0004](0004-one-process-per-instance.md)), which answers no other request while it reads, and an account writes the text.

## Considered options

- A limit for each construct that MDC reads slowly, as `PARAGRAPH_BRACKET_LIMIT` does for the brackets. Set aside because a search of the short repeated texts finds thousands of slow ones: each limit leaves the others open.
- An interruption of the reading in the process of the server, with `node:vm`. Set aside because it stops no reading that exhausts the memory, and because an interrupted Shiki colors the next decks no more.
- A reading in a thread when a deck is published, and the page read by the process as before. Set aside by Lucas on 2026-12-15: a text read just under the limit then keeps the process busy at its first visit.

## Decision

One thread of the process (`node:worker_threads`) reads every deck the built server draws, one at a time. The publication of a deck, from the editor and from `content:push`, checks its text there too ([0020](0020-tolerant-reading-strict-publication.md)), and the first visit of the version finds the slides read by this check. `layers/studio/server/utils/deck-reading.ts` alone opens it, with a limit of memory, and stops it when a reading passes its limit of time: the server opens another one and goes on. `READING_LIMITS` of `reading-queue.ts` holds the limits.

The catalog and the preview image of a frozen deck take there the title slide and the number of slides of each version (`layers/studio/server/utils/deck-outlines.ts`), which the server keeps by version.

The published pages are read first, then those whose last reading was slow, then the drafts and the publications, then the catalog. An account has two readings at once, and a limited time of slow readings. The server keeps the slides of the published decks, up to a number of nodes.

The thread returns the slides and the frontmatter. The process that draws the page adds the options of the theme, since it alone knows the themes an instance publishes. `usePresentation` asks the reading to `event.context.readPresentation`, which a host of `@vignettes/nuxt` may provide: in development, in a frozen bundle and in an application without the studio, the render reads the deck itself.

We revise this decision if an instance runs several processes, or if the decks that people write come close to the limits.

## Consequences

- A deck that the thread cannot read shows a page that says so, with the status 422, and the other pages answer.
- A publication waits for its turn, and for the reading of its text. After this wait, the server compares the published version, the freeze and the trash, and refuses with a 409 a version that another one replaced. It reads again the right of an account to edit the deck, and its role for a session; a personal token and `content:push` keep the role read at the start of the request.
- A page waits for its turn the first time the server reads its deck, after each start of the process.
- After a start, a card of the catalog may show the title of its deck alone, and a frozen page go without its preview image, for the visits that come before the server has read the deck.
- The thread takes part of the memory of the container, up to its own limit.
- Vue still draws the HTML of a page in the process, at each visit: the limit of nodes bounds one page, and many visits of a heavy deck at once still make the others wait.
- The thread is built apart from the server, by `layers/studio/build/reading-thread.ts`: an import of a module of the server would start a second server in it. When we add an extension of the format, we register it in `layers/studio/server/reading/register-format.ts` too.

## Confirmation

- `eslint.config.js`, in error in the CI: `layers/studio/server/utils/deck-reading.ts` is the one file of the server that imports `Worker` of `node:worker_threads`, and a file outside `layers/studio/server/reading` does not import `checkDeck`, `slideRanges` or `readTitleSlide`. The rule reads the static imports that name a package or an alias; the review checks the relative paths and `import()`. `test/unit/lint-boundaries.test.ts` checks the rule.
- `test/unit/reading-queue.test.ts`, in error in the CI: the limits, the order of the queue, the decks kept, and the reading that follows a stopped thread.
- `test/unit/publish-digest.test.ts` and `test/unit/content-routes.test.ts`, in error in the CI: a deck published or frozen during the reading is not overwritten.
- `test/unit/deck-outlines.test.ts`, in error in the CI: the catalog lists a deck the server has not read, or cannot read.
- `test/e2e/heavy-deck.e2e.ts`, in error in the CI, on the built server: the page of a deck too heavy, another page drawn meanwhile.
- `test/unit/reading-thread.test.ts`, in error in the CI: the thread registers what the modules of the application register in the server. `test/unit/use-presentation.test.ts`: a page without a host reads its deck, and a page whose host gives no reading fails.
- The log of the server, read by hand: it names a thread that registers other components than the server, or whose limit of memory `NODE_OPTIONS` lifts.
