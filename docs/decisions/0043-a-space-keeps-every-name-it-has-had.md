---
status: proposed
date: 2026-12-31
decision-makers: Lucas Poulain
---

# 0043 A space keeps every name it has had

## Context and problem

Which names can a space take, and what becomes of a name it leaves? The name of a space is part of the addresses of its studio and of its decks ([0042](0042-the-decks-of-a-space-on-a-subdomain-of-the-deck-origin.md)), and links to these addresses circulate outside the instance.

## Decision

The name of a space is a DNS label in lower case that is neither the first segment of a route, a page or a public file of the instance, nor another name of `RESERVED_SPACE_NAMES` in `shared/origins/space-address.ts`, and that does not contain `vignettes`. When the studio is a subdomain of the deck domain, no space takes the name of that subdomain either, since the origin of its decks would be the studio: `spaceNameRefusal` of the same module gives the reason of a refusal, and `mise run space:create` and `mise run space:rename` stop without `NUXT_STUDIO_URL` and `NUXT_PUBLIC_DECKS_URL`. A space keeps every name it has had: a page asked under an earlier name redirects to the current one, the other routes answer under it, and no other space takes it. A space can take back a name it has had.

An owner changes the name from the page of their account. Since each name stays reserved, a space has four names at most this way, the first one and three changes (`MAX_SPACE_NAMES` of `shared/spaces`); `default`, which the migration gave to the first space, does not count. The operator has no such limit, with `mise run space:rename`.

## Consequences

- A link shared under an earlier name keeps leading to the same space.
- The password of a deck and the pass of a signed-in reader are cookies of the earlier address: a reader gives them again after a change.
- A name, once given, is never free again for another space.
- Every name of a space has its address as soon as it is given, through one DNS record and one certificate for all of them ([0050](0050-one-certificate-for-the-decks-of-every-space.md)).
- A subdomain of the deck host that already leads to another service joins the reserved names, once no space has or has had that name.
- A name that people would read as one of the operator, such as `support`, joins the reserved names, once no space has or has had that name: the address of that space would answer 404.
- A new first segment of a route, a page or a public file of the instance joins the reserved names.

## Confirmation

- `test/unit/space-store.test.ts` checks the form of a name and the refusal of a name that contains `vignettes`, in error in the CI. It checks on each adapter that a space is found by each name it has had and takes back an earlier name, and on PGlite that a name of a space, current or earlier, is never given to another space, and that an owner gives a fourth name and no fifth.
- `test/unit/space-scripts.test.ts` checks that the scripts refuse the name of the studio and a missing address, and `test/unit/database-ready.test.ts` that the server refuses to start on a space that has had the name of the studio, in error in the CI.
- `test/unit/space-addresses.test.ts` checks an earlier name for a read and a write, and a 404 for a name that no space has had, in error in the CI.
- `test/e2e/spaces.e2e.ts` changes the name of a space while an editor is open there, which connects again and keeps what is typed, in error in the CI.
- `test/unit/origins.test.ts` checks that the reserved names hold the first segment of every route, page and public file, in error in the CI.
