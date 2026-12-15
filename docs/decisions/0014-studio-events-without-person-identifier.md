---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0014 The studio sends its events from the browser, from a closed catalog, without an identifier of the person

## Context and problem

How does the studio count the actions of its users, so that we read the real paths through the studio while the measure stays exempt from consent? The [CNIL](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies-solutions-pour-les-outils-de-mesure-daudience) exempts from consent an audience measure whose statistics are anonymous and are not cross-checked with other processing. The events have to keep their meaning while the interface of the studio changes, with new modes of the editor and new components.

## Considered options

- A random identifier drawn at sign-in and kept in the browser for 13 months, with no link to the account. Set aside because it adds a tracker in the browser, which the privacy page would have to announce, and the reports of Umami do not read it, so the paths over several days would be read in SQL.
- A keyed hash of the account, computed by the server. Set aside because the operator holds the table of accounts and can compute the hash again, so the data is pseudonymous and leaves the exemption: it would need a legal basis, a setting to object, a procedure to erase the rows of an account, and the information of the people measured.

## Decision

The studio sends an event from the browser, after the action succeeds or, for the PDF export, when the print view opens, or, when the server refuses a publication, with the codes of its errors ([0020](0020-tolerant-reading-strict-publication.md)), through `track()` of `layers/studio/src/composables/useStudioEvent.ts`. `STUDIO_EVENTS` of `layers/studio/shared/telemetry/events.ts` declares each event and its data, and each property of the data takes a value from a fixed list or a boolean. An event carries no identifier of the account, no slug, no title, no typed text and no referrer: its address and its title are the route template of the page. An event names an action on an object in the past tense, and `via` names the part of the interface it starts from. A value that comes from a registry of the code is read in that registry, and a component registered at runtime is sent as `extension`.

## Consequences

- We read the paths of one visit in the reports of Umami; the paths of one person over several days stay unknown.
- An action on a private deck or a draft is counted without its name or its address, as the privacy page states.
- An action made by a script or with a token, through the server, is not counted.
- A new interface for an action adds a value to `via`, and a new component or status is counted without a change of the catalog. We keep the name of an event and the meaning of its data; a change that alters them declares another event ([architecture.md](../architecture.md#telemetry)).

## Confirmation

- `test/unit/studio-events.test.ts` checks, in error in the CI, that each property of the catalog is an enum, a literal or a boolean, that `studioEventData` refuses a value outside its lists, that each event of the catalog has a call to `track` in `layers/studio/src`, and that the event carries the route template without a referrer.
- The `UMAMI_SENDER` pattern of `eslint.config.js` refuses, in error, an import of `sendToUmami` outside `useStudioEvent.ts` and, in the site, the page views plugin and `useSandboxEvent.ts`; a direct `fetch` to the sending API escapes it, and the reviewer checks it by hand.
- The reviewer checks by hand that a change keeps the name and the meaning of an existing event.
