---
status: proposed
date: 2026-12-30
decision-makers: Lucas Poulain
---

# 0050 One certificate serves the decks of every space

## Context and problem

How does the address of a new space get its certificate? The decks and the editor of a space run on `<space>.<deck host>` ([0042](0042-the-decks-of-a-space-on-a-subdomain-of-the-deck-origin.md)), and a person creates a space without the operator ([0046](0046-a-person-creates-their-spaces.md)). Until that address answers over HTTPS, the owner of the space cannot write.

## Considered options

- A certificate for each space, which the proxy asks for at the first visit. Set aside because [every certificate is published in public logs](https://letsencrypt.org/docs/ct-logs/), so the name of a space, often the name of a person, would stay there after the space is erased ([0048](0048-the-server-erases-the-closed-spaces-itself.md)). Let's Encrypt also gives [50 new certificates a week for one domain](https://letsencrypt.org/docs/rate-limits/): a person who creates many spaces would block the address of the next ones.

## Decision

One DNS record and one certificate for `*.<deck host>` serve every space. The proxy passes every subdomain to the server, which finds the space from the name.

## Consequences

- A new space, or a new name of a space, answers at once.
- The name of a new space appears in no certificate.
- A certificate authority gives a wildcard certificate [after a check through DNS alone](https://letsencrypt.org/docs/challenge-types/): the operator lets the proxy answer that check at each renewal.
- The key of the certificate is valid for every subdomain of the deck host, those of other services included.
- A certificate that expires closes the address of every space at once: the operator watches its end date.

## Confirmation

- `test/unit/space-addresses.test.ts` checks that a name that no space has had answers 404, in error in the CI.
- The operator checks the certificate that the deck host serves. No check of this repository covers it.
