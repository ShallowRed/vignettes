---
status: accepted
date: 2026-12-06
decision-makers: Lucas Poulain
---

# 0028 An extension package checks the content of its blocks, and an error there refuses a publication

## Context and problem

Who checks what an author writes inside a block of an extension, such as the marks and the CSV data of a `::Chart`? The core knows the attributes a component declares and reads no meaning in their values or in the content of the block. The slide of a chart that cannot be drawn shows an error message to the readers, and the studio refuses to publish a deck with an error ([0020](0020-tolerant-reading-strict-publication.md)).

## Decision

This decision amends [0026](0026-extensions-add-media-schemes-a-key-and-checks.md): an extension package also declares block checks, each for one of its components, with `blockChecks` of `registerDeckExtension`. A block check reads the text of the deck alone, without network or DOM, and gives each of its codes a severity. `checkDeck` runs it, so the editor, `vignettes check`, `vignettes push` and each publication by the server find the same problems.

What a block check refuses, the slide does not draw. The core gives a check the blocks it reads as the render does (`packages/core/src/deck/checked-blocks.ts`), and leaves out the others: a block in an HTML comment, an opening line or an attribute that the render may read otherwise. It gives the code of a block that holds fenced code alone.

`@vignettes/charts` declares the check of `::Chart`, whose two codes, `chart-description` and `chart-data`, are errors. To the question whether a chart without a text alternative warns or blocks the publication, Lucas answered « Avertissement » on 2026-12-04: a missing `alt` or `marks` stays the warning that every required attribute gives.

## Consequences

- An author sees an unknown mark or an unreadable CSV in the editor, on its line, with the message of the slide, and fixes it before publishing.
- A wrong chart written in a form the core leaves out publishes, and its slide shows the message.
- The event `publication-refused` names every code of an extension `extension`, since `layers/studio/shared` knows no extension package: it counts these refusals without telling them apart.
- The server, one process per instance ([0004](0004-one-process-per-instance.md)), runs the block checks at each publication. When we write one, we bound its time on the largest deck.

We revise this decision if a check refuses a chart that its slide draws, or if an extension needs the content of a block beyond its attributes and its fenced code.

## Confirmation

- `test/unit/checked-blocks.test.ts` passes each way of writing a chart through the render parser and through `checkDeck`, and fails when the check refuses a chart that the slide draws, in error in the CI.
- `test/unit/chart-check.test.ts` checks the codes, their lines and the time of the check on a text as long as the largest deck; `test/unit/deck-extensions.test.ts` checks the refusals of the register. They run in error in the CI.
- ESLint keeps the files of `@vignettes/charts` that the command line imports to `@vignettes/core`, `d3-dsv`, `zod` and one another, in error, with a case in `test/unit/lint-boundaries.test.ts`.
