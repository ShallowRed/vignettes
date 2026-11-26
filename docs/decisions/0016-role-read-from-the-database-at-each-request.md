---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0016 The role of an account is read from the database at each request

## Context and problem

Where does the server read the role of the person who makes a request, so that a lowered role or a removed account applies from the next request? The owner of an instance changes the role of an account in the studio, and a session cookie lasts up to eight hours ([api-routes.md](../api-routes.md#session)). A personal token and the view pass of the deck origin act as their account, with no session of the studio.

## Decision

A session holds the identity of its account, its id, its login and the `sessionVersion` of the account when it opened, and the server reads the role from `users` at each request. `getActor` of `layers/studio/server/utils/actor.ts` reads the account through `useUserStore().getAccount()` and keeps the actor in `event.context.actor` for the rest of the request; `getDeckActor` reads the account of a view pass the same way, and `getActorFromRequest` the account of a collaboration socket when it opens. A session whose account is removed, whose id names another login, or whose `sessionVersion` is older than that of the account is anonymous, and the server clears its cookie. A logout and a change of role raise the `sessionVersion` of the account, which ends all its sessions. The session also seals the role given at login, which no code of the server reads. At the first login, `NUXT_OWNER_LOGINS` and `NUXT_EDITOR_LOGINS` give the initial role, and the database holds it from then on.

## Consequences

- A person whose role changes signs in again, and every guard reads the new role. A view pass of the deck origin ends at its next request, like the sessions of its account, and a personal token follows the new role from its next request.
- Each request that carries a session or a token reads one row of `users`.
- When the database does not answer, `resolveActor` gives the role of the login in `NUXT_OWNER_LOGINS` and `NUXT_EDITOR_LOGINS`, never the role in the cookie.
- A collaboration socket already open keeps its connection until it reconnects, since the server checks the session when the socket opens.
- A new guard reads the role from the actor that `getActor` or `getDeckActor` returns.

## Confirmation

- `test/unit/session-lifetime.test.ts` checks that a change of role ends the sessions of the account, `test/unit/stale-session.test.ts` that the session of a removed account or of another login is anonymous, `test/unit/personal-token.test.ts` that a token follows a lowered role from the next request, and `test/unit/user-store.test.ts` that `endSessions` and `setRole` raise the session version, on each adapter, in error in the CI.
- No test covers the fallback of `resolveActor` when the database does not answer, and no lint rule refuses a read of the role from the session: the reviewer checks both by hand.

## Open questions

- When the database does not answer, a person whose role was lowered, and whose login is still in `NUXT_OWNER_LOGINS` or `NUXT_EDITOR_LOGINS`, receives that role again. Do we keep this fallback, give the less privileged of this role and the role sealed in the session, or treat the request as anonymous?
