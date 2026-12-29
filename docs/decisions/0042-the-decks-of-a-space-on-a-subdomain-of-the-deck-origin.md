---
status: proposed
date: 2026-12-23
decision-makers: Lucas Poulain
---

# 0042 The decks of a space are served from a subdomain of the deck origin, and the studio names the space in its path

## Context and problem

Which addresses lead to the studio and to the decks of a space, on an instance that serves several spaces ([0039](0039-an-instance-serves-several-spaces-from-one-database.md))? A browser keeps the cookies, the storage and the scripts of one origin apart from those of another, and a deck page runs the content that the authors of its space write ([0003](0003-separate-deck-origin.md)). The links already shared to the decks of an instance, the command line already installed and the instances of one space keep working at the addresses they have.

## Considered options

- The decks of every space on the one deck origin, with the space in the path. Set aside because the decks of two spaces would share one origin, and the content security policy of their pages would be the only barrier between a deck and the decks of another space.

## Decision

This decision amends [0003](0003-separate-deck-origin.md): with `NUXT_SPACE_ADDRESSES=1`, an instance serves the deck pages of each space from a subdomain of its deck origin, `<space>.<deck host>`, and its studio from one origin, with the name of the space as the first segment of the path, `<studio>/<space>/…`: `<space>.vignettes.page` beside `app.vignettes.io/<space>/`. The setting needs `NUXT_STUDIO_URL` and `NUXT_PUBLIC_DECKS_URL`. Without it, an instance writes no space in its addresses and serves one space.

An address without a space names the first space: a page redirects to the address of the first space, and another route answers in the first space, so that a link already shared, the command line already installed and a tab opened before the setting keep working. The home page of the studio, `<studio>/`, leads each person to their own place: a member to the last space they opened in this browser or else to the first of their spaces, a visitor to the login page, and an account without a space to a page that says how to join one. A page of the instance, such as the login page or the page of the personal tokens, has one address, without a space. Each redirect between these addresses is temporary (302), so that a browser keeps none past a change of name.

## Consequences

- The browser keeps the cookies, the storage and the scripts of the decks of one space apart from those of another space.
- The routes and the pages read one path in every space: `server/plugins/space-path.ts` takes the name out of the path before h3 routes the request, and `server/middleware/00.space.ts` sets the base of the pages of the request to `/<space>/`. A collab socket names its space in its query.
- `shared/origins/space-address.ts` is the one module of the studio that writes and reads the address of a space. The command line, which imports nothing of `layers/`, writes the address of a space on the studio in `spaceAddress` of `packages/cli/src/space.ts`, and a test compares the two. An address that leaves the router of a page, a return after login and the address of a socket come from `useSpaceAddress`. A new route or page gets its owner, a space or the instance, in `shared/origins/routes.ts`. The names of a space follow [0043](0043-a-space-keeps-every-name-it-has-had.md).
- The editor previews a deck, and the catalog draws the title slide of each deck, on the origin of the studio, which every space shares ([architecture.md](../architecture.md#serving-scripts-in-decks)). There, the content security policy of the page is the only barrier between a deck and the other spaces of the person.
- A command that works in a space first reads its token, at the address of the space that `--space` names, or at the address without a space when the option is absent. On an instance with the space addresses, it then writes the name of the space in each address it calls. It stops an account of several spaces that names none, so that no command writes in a space the person did not choose, and keeps its records by the id of the space, which a change of name leaves as it is.
- Two subdomains of the deck domain are two origins of one site: a page of one space can set a cookie for the whole deck domain. The cookies that the server sets there carry the `__Host-` prefix in production, and a write is refused when its `Origin` is not the origin it reaches (`server/utils/same-origin.ts`).

## Confirmation

- `test/unit/space-addresses.test.ts` checks the reading of a name in the path of the studio and in the host of a deck, two requests at once in two spaces, and the space of a collab socket, in both modes, in error in the CI.
- `test/unit/origins-routing.test.ts` checks the redirects of each kind of address, and that every address of the first space answers as before or redirects to the same route in the first space, in error in the CI.
- `test/unit/last-space.test.ts` checks that the home page of the studio leads a member to their last space, and a visitor or an account without a space to none, in error in the CI.
- `test/unit/origins.test.ts` checks that every route and every page has its owner, in error in the CI.
- `test/unit/database-ready.test.ts` checks that the server refuses to start with the setting on a space whose name no address can hold, in error in the CI.
- `test/e2e/spaces.e2e.ts` runs two spaces on one instance in Chromium, and fails on any request of a page to a route of a space that does not name its space, in error in the CI.
- `test/unit/cli-spaces.test.ts` checks that the command line writes the address of a space as the studio does, that every command with the option `--space` stops an account of several spaces that names none, after the read of the token alone, and that two decks of the same slug in two spaces have one record each, in error in the CI.
- The `no-restricted-syntax` rules of `eslint.config.js` refuse a read of `spaceSlug` outside `server/utils/space.ts` and `server/plugins/space-path.ts`, and in `src/`, outside the login page and the account menu, which lead to pages of the instance, an address that leaves the router without `pageAddress` of `useSpaceAddress`, in error.

## Open questions

- Before people open a space themselves, we revisit the two limits that the consequences name: where the editor previews a deck and the catalog draws its title slides, and whether we ask for the deck domain in the Public Suffix List, so that a browser treats each subdomain as a site of its own.
