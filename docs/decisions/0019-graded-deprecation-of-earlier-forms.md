---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0019 We deprecate an earlier form for an announced period, with precautions graded by its reach

## Context and problem

How long does the core keep reading a form of the format that we have renamed or retired? The versions of a deck stay in the database and render as they were written, decks also circulate as `.md` files outside the studio, and authors and agents keep writing the forms they learned. Every form we keep stays in each reader of the format and in the reference of the deck authoring plugin, from which authors and agents learn the format.

## Considered options

- Reading every earlier form without limit, as [0005](0005-earlier-forms-stay-readable.md) decides. Set aside because each form we keep adds to what every reader of the format reads and to what an author or an agent learns.

## Decision

This decision amends [0005](0005-earlier-forms-stay-readable.md): an earlier form stays readable for a period we announce, then we retire it. When we rename or retire a form, we add it to `LEGACY_FORMS` of `packages/core/src/deck/legacy-forms.ts` with its conversion into the current form, as 0005 says, and we announce how long the core keeps reading it. When the period ends, we remove the form from `LEGACY_FORMS` and from the readers of the core.

We grade the precautions by the reach of the change: a form that structures a deck, or that many decks hold, gets more precautions than a form that few decks hold. As in 0005, the syntax has no version.

## Consequences

- `LEGACY_FORMS` lists the forms under deprecation, and loses an entry when a period ends.
- Once a form is retired, a deck that still holds it, as a stored version or a `.md` file, renders that text as the current format reads it.
- During the period, the editor marks an earlier form and offers its conversion, and `scripts/content-import.ts` names the decks that hold one.
- When we rename or retire a form, we announce its period in the same pull request. When we remove a form, we check that its period has ended.

## Confirmation

- `test/unit/legacy-forms.test.ts` checks the conversions of `LEGACY_FORMS`, in error in the CI.
- No check reads the period of a form: the reviewer checks by hand that a pull request which renames or retires a form announces its period, and that a pull request which removes a form comes after the end of its period.

## Open questions

- The length of a period for each reach. As points of comparison, Kubernetes stops serving a beta API 9 months or 3 minor releases after its deprecation, whichever is longer ([deprecation policy](https://kubernetes.io/docs/reference/using-api/deprecation-policy/)), and Python keeps a deprecation for two years at least and prefers five ([PEP 387](https://peps.python.org/pep-0387/)).
- How we judge the reach of a change: by the number of decks that hold the form, by its place in the structure of a deck, or both.
- Where we announce a period, so that the authors of decks outside the studio read it.
- Which precautions a form of wide reach gets, for example a conversion of the stored versions and drafts through `ContentRewrites` of `layers/studio/server/db/ports.ts` before the core stops reading it.
