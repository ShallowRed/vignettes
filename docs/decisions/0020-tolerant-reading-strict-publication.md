---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0020 The renderer always shows a deck, and the studio refuses to publish a deck with an error

## Context and problem

What does the renderer do with a deck that holds a mistake, and which decks may an author publish? The preview renders the draft at each change of the text, and a published version stays in the database as the text that readers open. A deck can name a component in code that the instance which renders it does not register ([0021](0021-common-components-and-three-kinds-of-extension.md)).

## Considered options

- Publishing every deck, whatever `checkDeck` finds in it. Set aside because an error, as `DeckProblemSeverity` of `packages/core/src/deck/check.ts` defines it, breaks or drops content, and readers open the published version.

## Decision

The render module, `packages/nuxt`, shows every deck it receives. A component of a slide that throws draws nothing, and the rest of the slide and of the deck draws (`useSlideErrorBoundary` of `packages/nuxt/src/runtime/composables`). A component that the instance does not register renders its content in its place, as `keepKnownComponents` of `packages/nuxt/src/runtime/utils/slide-rendering.ts` does, and we add a visible signal that names the missing component.

The studio refuses to publish a deck in which `checkDeck` finds a problem of severity `error`, on each route of the server that writes a published version: `POST /api/presentations/:slug/publish`, which the editor and `vignettes push` call, and `POST /api/content/push`, which `mise run content:push` calls. `vignettes push` already sends nothing while a file holds an error. A problem of severity `warning` or `info` lets the publication through. A component that the instance does not register is a warning in `checkDeck`. The pull request that [issue 32](https://github.com/ShallowRed/vignettes/issues/32) tracks applies the refusal on both routes, makes the editor take the severity of `checkDeck` for a component that the instance does not register, and adds the signal to `keepKnownComponents`.

We revise this decision if authors find the refusals irritating, or if refusals come from cases we did not foresee. To see them, the editor sends an event of the studio for each refused publication, with the code of each error and without the deck ([0014](0014-studio-events-without-person-identifier.md)), in the pull request that applies the refusal; at each audit, we read the most refused codes in Umami and keep a list of the irritating refusals. A refusal of `vignettes push` sends no event, like every action made with a token.

## Consequences

- A reader always sees a deck, and a version holds no problem that `checkDeck` classed as an error when it was published.
- An author fixes each error before publishing; the draft keeps saving while it holds errors. Versions published before the refusal render as they are.
- The severity we give a check of `checkDeck` decides whether it blocks a publication, so we choose it when we add the check.

## Confirmation

- `test/unit/check-deck.test.ts` checks the problems that `checkDeck` finds and their severities, in error in the CI.
- `test/unit/slide-rendering.test.ts` checks that `keepKnownComponents` replaces an unknown component by its content, in error in the CI. The pull request that adds the signal adds its test there.
- The pull request that adds the refusal tests both publication routes: a deck with an error is refused, a deck with a warning publishes, in error in the CI.
- The reviewer checks by hand the severity of a new check.
