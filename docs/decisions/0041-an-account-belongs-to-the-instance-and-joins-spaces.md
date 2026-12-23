---
status: proposed
date: 2026-12-23
decision-makers: Lucas Poulain
---

# 0041 An account belongs to the instance, and joins spaces

## Context and problem

Does a person who works in several spaces of one instance have one account or one per space? A person signs in through GitHub or Google, and the role of an account is read from the database at each request ([0016](0016-role-read-from-the-database-at-each-request.md)).

## Considered options

- One account per space, with the column of the space on the accounts. Set aside because a person would sign in again for each space, and would have no list of their spaces.

## Decision

This decision amends [0016](0016-role-read-from-the-database-at-each-request.md) and [0040](0040-the-database-filters-the-rows-of-a-space.md): an account belongs to the instance, and a membership gives it a role in one space, owner, editor or viewer. The role of an account in a space is read from its membership at each request, as 0016 reads it from the account, and an account without a membership in a space holds no role there. An account reads the list of its spaces from its memberships: on PostgreSQL, the policy `own_memberships` of `space_members` opens the memberships of one account in every space, for reading alone, in a transaction that names the account in the setting `vignettes.account` and names no space. `AccountStore.spaces` is the one method of a store that opens such a transaction. The grants on a deck or a folder belong to the space of that deck or folder. On an instance with the space addresses ([0042](0042-the-decks-of-a-space-on-a-subdomain-of-the-deck-origin.md)), a login creates an account without a membership: `NUXT_OWNER_LOGINS`, `NUXT_EDITOR_LOGINS` and the first account of a new instance give a membership in the first space, and a person joins a space when its owner invites them or a deck is shared with them. On an instance without them, a login makes the account a member of its one space. The role of a membership is the role that [0023](0023-publication-by-an-account-without-a-global-role.md), [0030](0030-every-public-deck-in-the-public-catalog.md), [0032](0032-a-token-files-a-deck-a-person-opens-its-access.md) and [access-matrix.md](../access-matrix.md) call the global role.

## Consequences

- A person signs in once and moves between their spaces in the same session.
- The owner of a space sees the accounts that are members of it, and removing a person from a space removes their membership and their grants there, never their account. A route that names an account by its id answers 404 for an account that is not a member of the space.
- An account without a membership in a space keeps its session, its tokens and its logout there, and holds no role in it. With the space addresses, a refusal answers it 404 where a visitor reads 401, since it may hold a role in another space.
- The memberships are the one source of the role in a space: an account carries no role of its own.
- The variables that give the owners and editors of an instance seed the memberships of its first space.
- A personal token belongs to an account, and acts with the role of its account in a space where that account holds a membership. With the space addresses, the owner of a space revokes no token of a member, and a change of role leaves the sessions of the account open ([0016](0016-role-read-from-the-database-at-each-request.md)), since both act in the other spaces of the account.
- Removing an account removes its memberships and grants in every space, and its name from the comments it wrote.

## Confirmation

- The contract tests of the stores check the memberships on two spaces on PGlite, with an account that is a member of one only, in error in the CI.
- `test/unit/space-store.test.ts` checks that the policy `own_memberships` opens the memberships of one account alone, that it writes none, and that it adds nothing in a transaction that names a space; `test/unit/row-security.test.ts` checks that `space_members` is the one table with a second policy. They run in error in the CI.
- The tests of the access matrix ([access-matrix.md](../access-matrix.md)) check that each role comes from the membership, for a session and for a personal token, in error in the CI.
- `test/unit/accounts-without-space.test.ts` checks, in both modes, the role a login gives and the answer to an account without a role in the space, and with the space addresses, that an owner takes a member out of the space without removing its account, leaves its sessions open and revokes none of its tokens; `test/unit/login-in-spaces.test.ts` checks that a login gives its role in the first space whatever space the address names, in error in the CI.
