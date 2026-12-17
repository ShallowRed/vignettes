---
status: proposed
date: 2026-12-17
decision-makers: Lucas Poulain
---

# 0032 A personal token files a deck in the catalog, and a person opens its access

## Context and problem

Which settings of a deck does a personal token change? The folder of a deck is an access axis ([0023](0023-publication-by-an-account-without-a-global-role.md)): the grants of a folder open its decks to their holders. A token acts as its account, its role capped at `editor`, and the command line, published on npm, sends the requests of a token.

## Considered options

- A token changes the family, the variant label and the replacement, without the folder. Set aside because sorting the catalog moves decks between folders, which then stays a gesture in the studio.
- A token changes every setting of the panel, the status and the password included. Set aside because the status and the password open a deck to visitors, and a person decides who opens a deck.
- Keeping the alias with a session in the studio. Set aside on 2026-12-17 because an alias keeps the access rules of the deck and is needed before `vignettes freeze`, which already runs with a `write` token.
- One command of the command line per setting. Set aside because a sort changes several settings of several decks, which one command does in one call.
- `vignettes push` reads the settings from keys of the text. Set aside because a `managed` row reads no access key of its text (`layers/studio/shared/presentations/publication-access.ts`), and the text would become a second source of the settings.
- A collaborator who holds an `editor` grant files a deck with a token. Set aside because the studio leaves the filing of a deck to an owner or an editor, as it leaves the freeze.

## Decision

This decision completes [0023](0023-publication-by-an-account-without-a-global-role.md) without changing it, and amends the rule of [access-matrix.md](../access-matrix.md#personal-tokens) that left the status and the sharing of a deck out of the routes of a token. On 2026-12-11, Lucas answered three questions on the settings, the form of the command and the rights: « Rangement + dossier + catalogue (Recommandé) », « vignettes set (Recommandé) » and « Éditeur et Propriétaire (Recommandé) ». Decision [0030](0030-every-public-deck-in-the-public-catalog.md) then removed the catalog setting from the product.

`PATCH /api/admin/decks/:slug` accepts a `write` token, and keeps its guard `assertPrivileged`: an account of the owner or editor role. A token changes the fields of `TOKEN_META_FIELDS` of `layers/studio/shared/presentations/requests.ts`: the folder, the alias, the family, the variant label and the replacement. The route refuses with 403 a token that sends a field of `SESSION_META_FIELDS`: the status and the password stay with a session, and the sharing of a deck stays out of the routes of a token. `requests.ts` is the one module that says which fields a token changes. An alias change keeps its 409 checks on frozen decks (`frozen`) and duplicate directory names (`name-taken`), and `TOKEN_LIST_FIELDS` exposes `alias` to `vignettes list`.

The route answers 404 for a deck whose row is not `managed`, to a token and to a session: such a row takes its status and its password from its published text, and a patch would change its access. A change of folder writes a `deck-folder-change` line in the security log, since the folder decides which grants open the deck.

`vignettes set` of the command line sends this request, and copies the names of `TOKEN_META_FIELDS`.

We revise this decision if a token moves a deck to a folder whose grants open it to people who were not meant to read it, or if the collaborators of an instance, who hold an `editor` grant without a global role, ask to file their decks from the command line.

## Consequences

- An agent or a script sorts the catalog of an instance without a session in the browser, and a person opens the access of each deck in the studio.
- The answer of the route to a token holds the slug and the fields of `TOKEN_META_FIELDS` alone; a session receives the whole row.
- A stolen `write` token of an editor can move a deck to a folder whose grants open it to other people; the `deck-folder-change` line of the security log records each such move, with the prefix of the token.
- `?dry-run` runs every check of the route and answers the row the deck would have, without writing.
- The settings panel of the studio sends the fields that changed since it opened, so that a save leaves alone a setting that another request changed meanwhile.
- A field added to `DeckMetaPatchSchema` goes into `TOKEN_META_FIELDS` or `SESSION_META_FIELDS`, and the second list is the default for a field that opens or closes a deck.

## Confirmation

- `test/unit/deck-meta-fields.test.ts` checks, in error in the CI, that `TOKEN_META_FIELDS` and `SESSION_META_FIELDS` split the keys of `DeckMetaPatchSchema`.
- `test/unit/personal-token.test.ts` checks, in error in the CI, the fields a token changes, the 403 of a field of a session, of a `read` token and of the token of a viewer who holds a grant, the 409 of a taken alias (`name-taken`) or of a frozen or archived deck (`frozen`), and the 404 of a row that is not `managed`.
- `test/unit/deck-family-handlers.test.ts` and `test/unit/security-log.test.ts` check, in error in the CI, the dry run, the answer to a token, and the lines of the security log and of the catalog.
