---
status: accepted
date: 2026-12-23
decision-makers: Lucas Poulain
---

# 0027 A deck is frozen in two gestures, and the freeze and the unfreeze are the one way a request changes its frozen state

## Context and problem

Who changes whether a deck is frozen, and what does the instance check before it serves a deck from a bundle? A frozen or archived deck answers at `/p/<alias>` with a bundle built from its published version, and its editors cannot edit it. The bundle is built outside the instance, with the build tools and the publication key, which the instance never holds ([0025](0025-published-bundle-files-under-a-secret-path.md)); a deck served from a missing bundle, or from a bundle of another text than its published version, shows its readers an empty page or a text that nobody published.

## Considered options

- One command that builds the bundle and freezes the deck. Set aside because building takes the build tools, the variables of the instance and the publication key, which the people who run the instance hold, and an owner or an editor of the studio holds none of them. To the question of the number of gestures, Lucas answered « Deux gestes » on 2026-12-03.
- The metadata patch, `PATCH /api/admin/decks/:slug`, and `POST /api/content/push` kept as ways to freeze, beside the freeze route. Set aside because they would write `lifecycle` and `frozenBundle` with no check of the bundle and no line in the security log, and `content/push` accepts a `write` token. To the question « Le gel et le dégel deviennent-ils la seule façon de changer l'état gelé d'un deck ? », Lucas answered « Oui, seule façon » on 2026-12-04.
- Archiving by the metadata patch, without the checks of the freeze. Set aside because `/p/` serves an archived deck from its bundle, as it serves a frozen one. To the question « Archiver un deck passe-t-il par le gel, avec les mêmes contrôles ? », Lucas answered « Oui, par le gel » on 2026-12-04.

## Decision

A deck is frozen in two gestures. The people who run the instance build the bundle from the published version of the deck and publish it, with `mise run freeze` and `mise run freeze:push`. Then an account of the owner or editor role freezes the deck, from its menu in the studio or with `vignettes freeze <slug>`, by a session or a `write` token: to the question of who freezes, Lucas answered « Owner et editor » on 2026-12-03.

`POST /api/presentations/:slug/freeze` freezes a deck, and archives it with `archive: true`: an archived deck is frozen and leaves the public catalog. The route refuses, with a code of `LIFECYCLE_REFUSALS` in the `data.reason` of a 409, a deck without an alias, a bundle without the page of the deck, a bundle without a publication mark on an instance that has a static bucket, a bundle whose text differs from the published version, and a bundle name that another deck of the alias directory answers to. `POST /api/presentations/:slug/unfreeze` makes a frozen or archived deck live again, by the same roles: to the question « Dégeler un deck entre-t-il dans ce chantier, avec les mêmes rôles ? », Lucas answered « Oui, dégeler aussi » on 2026-12-04.

[0039](0039-an-instance-serves-several-spaces-from-one-database.md) amends this decision: a deck is frozen in the first space of an instance alone, and the freeze route refuses a deck of another space with a 409 that has no code of `LIFECYCLE_REFUSALS`, whose message gives the reason.

These two routes are the one way a request writes the `lifecycle` and the `frozenBundle` of an existing deck, through `server/utils/deck-lifecycle.ts`, and each accepted change writes a line in the security log. The metadata patch refuses both fields and a change of the alias of a frozen or archived deck. Two requests create decks: `content/push` creates a live deck, writes the alias of a `registry` entry, and leaves a frozen or archived deck as it is; `POST /api/recette/seed` creates the trial decks of the acceptance kit archived, on a development instance. The tools of the operator that copy the state of a database, `scripts/content-pull.ts` and `scripts/content-import.ts`, and the data migrations write these fields outside a request.

We revise this decision if the instance builds a bundle itself, or if a deck must be frozen without an alias.

## Consequences

- The instance serves a deck from a bundle only after it checked, at the freeze, that the bundle holds the published version of the deck. A publication or a theme rename after the freeze changes the published text: the deck keeps its bundle, and a new freeze answers `stale` until the people who run the instance build a new bundle.
- Freezing a deck takes two people when the owner or the editor does not run the instance, and the second gesture fails until the first one is done.
- `vignettes freeze` and `vignettes unfreeze` give the code of a refusal in their text and their `--json` output, and the studio shows its sentence in the language of the studio.
- A publication whose check passes just before a freeze and whose write comes just after leaves a deck frozen on a bundle of an earlier text; an unfreeze, a new bundle and a new freeze repair it.
- When we add a code to `LIFECYCLE_REFUSALS` (`packages/core/src/lifecycle-refusals.ts`), we write its sentence in `packages/cli/src/messages.ts` and in the two `catalog.json` of the studio. A new route that changes the frozen state of a deck calls `freezeDeck` or `unfreezeDeck`.

## Confirmation

- `test/unit/deck-lifecycle.test.ts` checks the roles, each refusal of the freeze and the unfreeze, the line of the security log, and the same access options of the deck before and after a change; `test/unit/lifecycle-refusal.test.ts` checks the rules of `shared/presentations/lifecycle.ts`, the name of a trashed deck included; `test/unit/deck-meta.test.ts` checks the conditional write on SQLite and PostgreSQL. They run in error in the CI.
- `test/unit/deck-family-handlers.test.ts` and `test/unit/content-routes.test.ts` check that the metadata patch and `content/push` refuse or skip the frozen state, and `test/unit/personal-token.test.ts` that both routes accept a `write` token, in error in the CI.
- `test/unit/cli-commands.test.ts` and `test/e2e/cli.e2e.ts` check the two commands against a fake instance and the built server; `test/unit/i18n-locales.test.ts` checks a sentence per code in both languages.
- The reviewer checks by hand that `server/utils/deck-lifecycle.ts` is the one server module that writes the `lifecycle` and the `frozenBundle` of an existing deck for a request.
