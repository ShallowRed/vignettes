---
status: proposed
date: 2026-12-11
decision-makers: Lucas Poulain
---

# 0030 Every public deck is in the public catalog

## Context and problem

Which decks does the public catalog of an instance list? The status of a deck says who opens it, its folder where it sits, and its lifecycle whether it is archived; whoever has a global role or a grant on a deck finds it in their catalog.

## Considered options

- The studio as the one source of the setting, with a warning of `checkDeck` on the access keys of the text and a command of the command line to set them. Set aside because it keeps a setting that the coming rework of the catalog and of the access may replace.
- The text as the one source of the setting, with the settings panel writing the frontmatter. Set aside because an earlier text pushed by a client would reopen a deck that the studio closed, which the `managed` row prevents.
- A fourth status, public by link, in place of the setting. Set aside for the same reason as the first option, and because it adds a choice to the panel.

## Decision

This decision amends [0023](0023-publication-by-an-account-without-a-global-role.md), whose access axes of a deck lose `unlisted`. `canList` of `layers/studio/shared/access/decide.ts` lists a public deck that is live or frozen to every visitor, and lists every deck to an account with a global role or a grant on it. To keep a deck out of the public catalog, an editor makes it private or gives it a password. No setting of the studio, no key of the text and no option of a script takes a public deck out of the public catalog.

The frontmatter key `unlisted` is a form without effect in `LEGACY_FORMS` of `packages/core/src/deck/legacy-forms.ts`, of narrow reach under [0019](0019-graded-deprecation-of-earlier-forms.md): the editor and `vignettes check` mark it, and its conversion removes it.

## Consequences

- The public decks that a row kept out of the catalog enter it on each instance.
- An author who wants a deck reached by its link alone gives it a password, which every visitor of the link then types.
- The access of a deck has one rule fewer: the status and the lifecycle decide the public catalog, and the grants decide the catalog of an account.

## Confirmation

- `test/unit/access-decide.test.ts` checks, in error in the CI, `canList` on every status, lifecycle, role and grant.
- `test/unit/content-routes.test.ts` and `test/unit/content-import.test.ts` check, in error in the CI, that a public deck pushed or imported with `unlisted` is in the public catalog.
- `test/unit/legacy-forms.test.ts` checks, in error in the CI, that `unlisted` is a form without effect of narrow reach, which `checkDeck` marks without an error.
