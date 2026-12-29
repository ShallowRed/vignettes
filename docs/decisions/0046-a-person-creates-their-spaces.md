---
status: proposed
date: 2026-12-29
decision-makers: Lucas Poulain
---

# 0046 A person creates their spaces

## Context and problem

Who can create a space on an instance that serves several of them? The operator does not know the people who sign in, and a name that a space has had is never free again ([0043](0043-a-space-keeps-every-name-it-has-had.md)).

## Considered options

- The operator creates each space. Set aside for the instances that let accounts create spaces, because a person would wait for an answer before their first deck. It stays the rule of an instance without the setting.

## Decision

This decision amends [0041](0041-an-account-belongs-to-the-instance-and-joins-spaces.md): on an instance with the setting `NUXT_SPACE_SIGNUP`, an account whose provider verified its address creates spaces without the operator, and becomes the owner of each. A space is of one of two kinds. A personal space has one owner, the account that created it, and its other members are viewers: the owner alone writes there, with the people who hold a named right on a deck or a folder. A team space gives any role to its members. An account creates one personal space at most, and five spaces in all. The space starts with the limits of its kind, and keeps its decks private ([0045](0045-a-new-space-keeps-its-decks-private.md)).

`SpaceStore.open` applies these rules in one transaction, and `openingRefusal` of `shared/spaces/index.ts` holds them. `memberRolesOf` gives the roles of each kind.

## Consequences

- A person writes their first deck without an action of the operator.
- With the setting, the login through GitHub asks for the right to read the addresses of the account.
- The suspension of an account also closes its personal space, and leaves its team spaces open.
- An account that has a personal space is not removed while that space exists.
- A SQLite database holds one space, and its instance creates none.

## Confirmation

- `test/unit/space-creation.test.ts` checks the verified address, the two limits, the roles of a personal space and the answers without the setting, on PGlite, in error in the CI.
- The unique index `spaces_personal_account` refuses a second personal space of an account in the database.
