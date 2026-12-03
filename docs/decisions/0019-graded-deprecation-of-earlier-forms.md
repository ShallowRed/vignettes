---
status: accepted
date: 2026-12-03
decision-makers: Lucas Poulain
---

# 0019 We deprecate an earlier form for an announced period, with precautions graded by its reach

## Context and problem

How long does the core keep reading a form of the format that we have renamed or retired? The versions of a deck stay in the database and render as they were written, decks also circulate as `.md` files outside the studio, and authors and agents keep writing the forms they learned. Every form we keep stays in each reader of the format and in the reference of the deck authoring plugin, from which authors and agents learn the format.

## Considered options

- Reading every earlier form without limit, as [0005](0005-earlier-forms-stay-readable.md) decides. Set aside because each form we keep adds to what every reader of the format reads and to what an author or an agent learns.

## Decision

This decision amends [0005](0005-earlier-forms-stay-readable.md): an earlier form stays readable for a period we announce, then we retire it. When we rename or retire a form, we add it to `LEGACY_FORMS` of `packages/core/src/deck/legacy-forms.ts` with its conversion into the current form, as 0005 says, and we announce how long the core keeps reading it. When the period ends, we remove the form from `LEGACY_FORMS` and from the readers of the core.

We grade the precautions by the reach of the change. A form has a wide reach when many decks of an instance hold it, as `scripts/content-import.ts` counts them, or when it structures a deck, such as the split into slides or the meaning of a frontmatter key; a form inside one slide that few decks hold, or a frontmatter key without effect on the rendering, has a narrow reach. The core reads a form of narrow reach for 3 months after its announcement, and a form of wide reach for 12 months. We start with these periods and revise them with the first retirements. Each entry of `LEGACY_FORMS` gives its reach and the day we announced it, from which the core computes the date until which it reads the form (`LEGACY_READING_MONTHS`), and the editor, `vignettes check` and the reference of the deck authoring plugin show that date. Before the core stops reading a form of wide reach, a data migration converts it in the drafts and the published versions of every instance, through `ContentRewrites` of `layers/studio/server/db/ports.ts`; a form of narrow reach keeps the conversion that the editor offers. As in 0005, the syntax has no version.

## Consequences

- `LEGACY_FORMS` lists the forms under deprecation, and loses an entry when a period ends.
- Once a form is retired, a `.md` file that still holds it, or a stored deck that holds a form of narrow reach, renders that text as the current format reads it. A data migration rewrites the text of each published version it converts.
- During the period, the editor marks an earlier form and offers its conversion, and `scripts/content-import.ts` names the decks that hold one.
- When we rename or retire a form, we announce its period in the same pull request, by its reach and the day of the announcement in its entry. When we remove a form, we check that its period has ended.

## Confirmation

- `test/unit/legacy-forms.test.ts` checks the conversions of `LEGACY_FORMS` and the date until which the core reads a form of each reach, in error in the CI.
- No check reads the reach a pull request gives to a form, nor the end of a period: the reviewer checks by hand that a form has the reach this decision describes, that a pull request which renames or retires a form announces its period, and that a pull request which removes a form comes after the end of its period.
