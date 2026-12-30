---
status: proposed
date: 2026-12-23
decision-makers: Lucas Poulain
---

# 0016 The role of an account is read from the database at each request

## Context and problem

Where does the server read the role of the person who makes a request, so that a lowered role or a removed account applies from the next request? The owner of an instance changes the role of an account in the studio, and a session cookie lasts up to eight hours ([nuxt.config.ts](../../nuxt.config.ts)). A personal token and the view pass of the deck origin act as their account, with no session of the studio.

## Considered options

- A cache of the role with a time to live. Set aside because a lowered role would wait for the end of that time to apply, and the read of one row of `users` costs little: on 2026-11-30, over 5,000 reads among 1,000 accounts on a Mac Studio, the 95th percentile was 0.02 ms on SQLite and 0.3 ms on PostgreSQL in a local container, without the network between an application and its database server.

## Decision

A session holds the identity of its account, its id, its login and the `sessionVersion` of the account when it opened, and the server reads the role from the database at each request. [0041](0041-an-account-belongs-to-the-instance-and-joins-spaces.md) amends this decision: the role is the one of the membership of the account in the current space, a row of `space_members`. `getActor` of `layers/studio/server/utils/actor.ts` reads the account through `useAccountStore().getAccount()` and its role through `useMemberStore().roleOf()`, and keeps the actor in `event.context.actor` for the rest of the request; `getDeckActor` reads the account of a view pass the same way, `actorOfPass` the account of a collaboration socket that an edit ticket opened ([0049](0049-the-editor-runs-in-a-frame-of-the-deck-origin.md)), and `getActorFromRequest` the account of a socket that a session opened, when it opens and at its later checks. A session whose account is removed, whose id names another login, or whose `sessionVersion` is older than that of the account is anonymous, and the server clears its cookie. A logout raises the `sessionVersion` of the account, which ends all its sessions. A change of role raises it too on an instance without the space addresses ([0042](0042-the-decks-of-a-space-on-a-subdomain-of-the-deck-origin.md)); with them, a session of the account acts in its other spaces, and a change of role in one space leaves the sessions open. The session also seals the role given at login, which no code of the server reads. At the first login, `NUXT_OWNER_LOGINS` and `NUXT_EDITOR_LOGINS` give the initial role, and the database holds it from then on.

## Consequences

- Every guard reads a changed role from the next request of a session, a view pass or a personal token. On an instance without the space addresses, the person whose role changes also signs in again, and a view pass of the deck origin ends at its next request, like the sessions of its account.
- Each request that carries a session or a token reads its account and the membership that gives its role.
- When the database does not answer, `resolveActor` treats the request as anonymous and keeps the cookie: neither `NUXT_OWNER_LOGINS` and `NUXT_EDITOR_LOGINS` nor the role sealed in the session gives back a lowered role. The studio does little without its database ([0007](0007-content-in-the-database.md)), so this costs the people signed in nothing more during an outage.
- A collaboration socket already open follows a changed role within 30 seconds: the server reads the edit right again on a timer, and closes a socket that lost it.
- We revise this decision if a measure of the response time of the server shows that the read of the role weighs on it: the traces that the server sends to GlitchTip carry the span `actor.read` around each read of the role, inside the time of its route.
- A new guard reads the role from the actor that `getActor` or `getDeckActor` returns.

## Confirmation

- `test/unit/session-lifetime.test.ts` checks that a change of role ends the sessions of the account, `test/unit/accounts-without-space.test.ts` that it leaves them open with the space addresses, `test/unit/stale-session.test.ts` that the session of a removed account or of another login is anonymous, `test/unit/personal-token.test.ts` that a token follows a lowered role from the next request, and `test/unit/account-store.test.ts` that `endSessions` raises the session version, on each adapter, in error in the CI.
- `test/unit/stale-session.test.ts` also checks that a session is anonymous while the database does not answer, even for a login of `NUXT_OWNER_LOGINS`, in error in the CI.
- No lint rule refuses a read of the role from the session: the reviewer checks it by hand.

## Open questions

- Who reads the span `actor.read` in GlitchTip, and when, and which share of the time of a route makes us reopen this decision? Until we answer, we read it at each audit.
