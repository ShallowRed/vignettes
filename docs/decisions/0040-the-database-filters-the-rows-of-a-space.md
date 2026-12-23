---
status: proposed
date: 2026-12-23
decision-makers: Lucas Poulain
---

# 0040 The database filters the rows of a space

## Context and problem

How do we make sure that a request for one space never reads or writes a row of another? The stores reach the rows of every space through one connection pool ([0002](0002-storage-behind-ports.md)), and one query that forgets its filter would show the decks of one space to the people of another.

## Considered options

- A filter on the space in each query of the stores, held by a lint rule and by tests. Set aside because the isolation would rest on every query of the stores, and an omission shows the rows of another space.
- Several spaces on SQLite. Set aside because SQLite has no row security, so the filter would rest on the code alone.
- A second role for the server, without ownership of the tables, and the owner for the migrations alone. Set aside because each instance would need a second connection address and a migration step apart from the start of the server, while the check at the next start finds a table that lost its forced security.

## Decision

On PostgreSQL, each table whose rows belong to a space has row level security enabled and forced, with a policy that keeps the rows whose space is the one the transaction names in the setting `vignettes.space`. The server runs each call of a store in a transaction that sets this value, under a role that is neither a superuser nor `BYPASSRLS`; forced row security applies to the owner of the tables too. At start, the server refuses to serve on a superuser or `BYPASSRLS` role, or while a table of a space lacks forced row security. The column of the space takes this value by default, so an insert writes the space of its transaction. An instance on SQLite holds exactly one space, which a trigger keeps alone. [0041](0041-an-account-belongs-to-the-instance-and-joins-spaces.md) amends this decision: a second policy, on the memberships, lets an account read its own in every space.

## Consequences

- A query that forgets the space returns nothing of another space, and an insert into another space fails.
- Each call of a store opens a transaction, with `BEGIN`, the setting and `COMMIT`, which costs time on each call and holds a connection of the pool for the call; a store called outside a space fails.
- A server that reaches the database as a superuser or as a `BYPASSRLS` role sees every space, which the check at start prevents. A local PostgreSQL database for development is reached under a role that is not a superuser.
- An export with `pg_dump` under the role of the application holds the rows of the one space that its session names, and none when it names no space ([Export the database](../deploy-scalingo.md#export-the-database)).
- The owner of the tables can lift the forced security with `ALTER TABLE`. Only the migrations issue such statements, and the check at start finds a table left without it.
- The tables of the instance, the accounts among them, have no policy. The stores of a space read an account only by a join from a row of the space (a membership, a grant, a comment), and never write to the accounts or the tokens.
- Work that spans spaces, such as removing an account, sets the space of each in turn within one transaction.
- The PostgreSQL and SQLite adapters keep the same tables, columns and keys, and the SQLite adapter refuses a second space.
- A script or a migration of data that works on every space runs its work once per space, in the transaction of each.
- We revise this decision if the role that a host gives the application is a superuser or `BYPASSRLS`, since the server would refuse to start there.

## Confirmation

- The contract tests run on PGlite under a role that is neither a superuser nor `BYPASSRLS`, and check for each store that a row written in one space is absent from another, in error in the CI.
- A unit test reads the policies of the schema and fails while a table that belongs to a space has no forced row security, in error in the CI.
- A unit test makes the start fail on a superuser or `BYPASSRLS` role and on a table of a space without forced row security, in error in the CI.
- A unit test checks that the SQLite adapter refuses a second space, in error in the CI.
- A unit test reads the stores of a space and fails on a write to the accounts or the tokens, or on a read of the accounts outside the stores that join them, in error in the CI.
- The reviewer checks by hand that a new query of a store reaches the database through the transaction of its space.
