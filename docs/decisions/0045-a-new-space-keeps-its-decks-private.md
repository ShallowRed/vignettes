---
status: proposed
date: 2026-12-28
decision-makers: Lucas Poulain
---

# 0045 A new space keeps its decks private

## Context and problem

Who can open the decks of a space that a person creates on an instance they do not operate? The operator does not know the people who write there, and a deck that opens from its link alone can carry a phishing page at the address of the instance.

## Considered options

- Every space publishes. Set aside until the instance has the protections against abuse, such as the report of a deck.
- A new space opens a deck by a password, and not to everyone. Set aside at first because a phishing message can carry the link and the password, and because opening this later is easier than taking it back.

## Decision

This decision amends [0023](0023-publication-by-an-account-without-a-global-role.md): the axes it gives a publication hold in a space that publishes, and in any other space a publication leaves its deck private, without a password. A space opens decks to people without a named right, by a public status or a password, when its setting `publishes` is on. A space that `space:create` adds starts with the setting off, the first space of an instance starts with it on, and the operator of the instance alone changes it, with `mise run space:publishes` or `space:create --publishes`. In a space that does not publish, the server serves each deck as private and without a password, whatever its row or its text holds, and it refuses a request for another status or a password. When the setting turns on, each deck of the space first turns private and loses its password, trash included.

`servedAccess` of `shared/access/served.ts` applies the setting, in `useDeckMeta()` for a row and in `gateOptionsOf` for a published text. `publicationAccess` of `shared/presentations/publication-access.ts` applies it to a publication. [access-matrix.md](../access-matrix.md#a-space-that-does-not-publish) describes the answers of the routes.

## Consequences

- A person writes and shares decks with named people in a new space, without an action of the operator.
- A public link needs the operator to turn the setting on, then an owner or an editor to open the deck.
- Turning the setting off and on again loses the public statuses and the passwords of the space. The named grants stay.
- A route that reads the access of a deck goes through `useDeckMeta()` or `gateOptionsOf`. One that reads the archive or the text of a draft applies `servedAccess` itself.

## Confirmation

- The lint refuses `deckMeta` of the stores outside `server/utils/sources.ts`, in error in the CI.
- `test/unit/space-without-publication.test.ts` lists the reading routes of the server and fails on a route it does not classify. It asks each route that reads a deck as people without a right, in a space whose rows and texts open the decks to everyone or by a password, in error in the CI.
- `test/golden/access-matrix.test.ts` checks that the access policy decides there as for a private deck, in error in the CI.
