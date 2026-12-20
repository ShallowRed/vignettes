---
status: proposed
date: 2026-12-20
decision-makers: Lucas Poulain
---

# 0041 An account belongs to the instance, and joins spaces

## Context and problem

Does a person who works in several spaces of one instance have one account or one per space? A person signs in through GitHub or Google, and the role of an account is read from the database at each request ([0016](0016-role-read-from-the-database-at-each-request.md)).

## Considered options

- One account per space, with the column of the space on the accounts. Set aside because a person would sign in again for each space, and would have no list of their spaces.

## Decision

This decision amends [0016](0016-role-read-from-the-database-at-each-request.md): an account belongs to the instance, and a membership gives it a role in one space, owner, editor or viewer. The role of an account in a space is read from its membership at each request, as 0016 reads it from the account, and an account without a membership in a space holds no role there. The grants on a deck or a folder belong to the space of that deck or folder. The role of a membership is the role that [0023](0023-publication-by-an-account-without-a-global-role.md), [0030](0030-every-public-deck-in-the-public-catalog.md), [0032](0032-a-token-files-a-deck-a-person-opens-its-access.md) and [access-matrix.md](../access-matrix.md) call the global role.

## Consequences

- A person signs in once and moves between their spaces in the same session.
- The owner of a space sees the accounts that are members of it, and removing a person from a space removes their membership, never their account.
- The memberships are the one source of the role in a space: an account carries no role of its own.
- The variables that give the owners and editors of an instance seed the memberships of its first space.
- A personal token belongs to an account, and acts with the role of its account in a space where that account holds a membership.
- Removing an account removes its memberships and grants in every space, and its name from the comments it wrote.

## Confirmation

- The contract tests of the stores check the memberships on two spaces on PGlite, with an account that is a member of one only, in error in the CI.
- The tests of the access matrix ([access-matrix.md](../access-matrix.md)) check that each role comes from the membership, for a session and for a personal token, in error in the CI.
