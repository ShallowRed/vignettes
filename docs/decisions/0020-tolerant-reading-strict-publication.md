---
status: proposed
date: 2026-12-09
decision-makers: Lucas Poulain
---

# 0020 The renderer shows every deck within its reading limits, and the studio refuses to publish a deck with an error

## Context and problem

What does the renderer do with a deck that holds a mistake, and which decks may an author publish? The preview renders the draft at each change of the text, and a published version stays in the database as the text that readers open. A deck can name a component in code that the instance which renders it does not register ([0021](0021-common-components-and-three-kinds-of-extension.md)).

## Considered options

- Publishing every deck, whatever `checkDeck` finds in it. Set aside because an error, as `DeckProblemSeverity` of `packages/core/src/deck/check.ts` defines it, breaks or drops content, and readers open the published version.
- Drawing the other slides of a deck when `parseSettled` rejects the text of one. Set aside because the place to refuse such a text is `checkDeck`, which names its line in the editor and stops its publication, as it does for the YAML head, the frontmatter and the lines over the limit of closing brackets.

## Decision

The render module, `packages/nuxt`, shows every deck that `parseSettled` of `packages/nuxt/src/runtime/utils/settled-parse.ts` reads. A component of a slide that throws draws nothing, and the rest of the slide and of the deck draws (`useSlideErrorBoundary` of `packages/nuxt/src/runtime/composables`). A component that the instance does not register renders its content in its place, as `keepKnownComponents` of `packages/nuxt/src/runtime/utils/slide-rendering.ts` does; in the preview of the editor, a frame and a label name the missing component without changing the layout, and a deck read elsewhere shows the content alone.

`parseSettled` reads each text of the render. Its promise rejects on the texts that follow, and the render then answers with an error in place of the whole deck: a YAML head that holds an alias or a bound value that has no string form; a frontmatter that holds an alias; a text nested too deep for the compiler of MDC; lines that hold, between two empty lines, more closing brackets than `PARAGRAPH_BRACKET_LIMIT` of `packages/core/src/deck/reading-cost.ts`, which the parser of MDC reads in a time that grows as the square of their number. `checkDeck` reports such a YAML head or frontmatter as an error, and such lines as the error `too-many-brackets` on the first of them, found by `slowParagraph` of the same file: the editor keeps the last render of the preview and names the line, and the studio refuses to publish the text.

The studio refuses to publish a deck in which `checkDeck` finds a problem of severity `error`, on each route of the server that writes a published version: `POST /api/presentations/:slug/publish`, which the editor and `vignettes push` call, and `POST /api/content/push`, which `mise run content:push` calls. `vignettes push` already sends nothing while a file holds an error. A problem of severity `warning` or `info` lets the publication through. A component that the instance does not register is a warning in `checkDeck`. The editor takes the severity of `checkDeck` for a component that the instance does not register.

We revise this decision if authors find the refusals irritating, or if refusals come from cases we did not foresee. To see them, the editor sends the event `publication-refused` of the studio for each refused publication, with the code of each error, `extension` for a code that an extension declares, and without the deck ([0014](0014-studio-events-without-person-identifier.md)); at each audit, we read the most refused codes in Umami and keep a list of the irritating refusals in the private notes of the maintainer. A refusal of `vignettes push` sends no event, like every action made with a token.

## Consequences

- A reader sees every deck that `parseSettled` reads, and a version holds no problem that `checkDeck` classed as an error when it was published.
- A text nested too deep passes `checkDeck`: the studio publishes the text, and its readers see an error. Lines over the limit of closing brackets are an error of `checkDeck`, and the studio refuses to publish them. `checkDeck` counts the brackets over the whole text, and the render over each slide, and over the whole text too when the frontmatter gives no title: lines that run from one slide into the next are refused at publication although the render of a deck with a title reads them.
- An author fixes each error before publishing; the draft keeps saving while it holds errors. Versions published before the refusal render as they are.
- The severity we give a check of `checkDeck` decides whether it blocks a publication, so we choose it when we add the check.

## Confirmation

- `test/unit/check-deck.test.ts` checks the problems that `checkDeck` finds and their severities, among them `too-many-brackets` on lines over the limit of closing brackets, in error in the CI.
- `test/unit/slide-rendering.test.ts` checks that `keepKnownComponents` replaces an unknown component by its content, and names it with a label for the preview of the editor, in error in the CI; `test/e2e/deck.e2e.ts` checks that a deck read outside the editor carries no frame.
- `test/unit/publish-digest.test.ts` and `test/unit/content-routes.test.ts` check that both publication routes refuse a deck with an error and publish a deck with a warning, `test/e2e/cli.e2e.ts` that the built server reads the components of the extension packages, and `test/unit/editor-issues.test.ts` that the editor lists each blocking error, in error in the CI.
- `test/unit/hostile-deck.test.ts` checks that `parseSettled` rejects on an error of the compiler and on lines over the limit of closing brackets, and `test/unit/yaml-attributes.test.ts` that the parser of MDC rejects such a YAML head and such a frontmatter, which `checkDeck` reports as an error, in error in the CI.
- The reviewer checks by hand the severity of a new check.
