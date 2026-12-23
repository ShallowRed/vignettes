---
status: accepted
date: 2026-12-14
decision-makers: Lucas Poulain
---

# 0035 The editor reaches no route of its host

## Context and problem

How do the studio and a static page of the documentation site show the same editor of a deck? The site is generated as static files and has no server, no session and no database, while the edit page of the studio loads a draft, shares it through Yjs and saves it through the API. A person who writes a deck on the site sees the menus, the panels, the list of problems and the preview of the studio.

## Considered options

- The editor kept in `layers/studio`, with the `STUDIO_FOR_SITE` rule of `eslint.config.js` opened to its files. Set aside because the site would then read a layer whose modules call the routes of the studio, and only a reviewer would notice a new call.
- A static build of the studio application, as the bundle of one deck is built. Set aside by Lucas on 2026-12-13, who chose a page of the site built with the editor of the studio: the studio application carries its session, its catalog and its API client, which a static page cannot use.

## Decision

The editor of a deck is the Nuxt layer `@vignettes/editor` of `packages/editor`, which the application of a host extends and whose `DeckEditor` a page of that host mounts: the edit page of the studio, and the page of the site that Lucas chose on 2026-12-13. `DeckEditor` reaches no route of its host. It receives the text and what the host reads from a server through its props, gives back the text through `v-model`, emits the images a person picks, and reports each of its events to the `track` prop. The host sends these events, uploads the images and saves the text.

`packages/editor/src/events.ts` is the one source of the events of the editor and of their schemas, without Vue or Nuxt; a host composes its own catalog of events from it. The editor carries the messages its files read, in `packages/editor/i18n/locales`, and `@nuxtjs/i18n` merges them with those of the host. The layer declares the CodeMirror and Reveal packages that the studio also reads, through the same entry of the catalog, so the root, the editor and the site resolve one copy of each.

We revise this decision when a host needs the editor to read from a server something its props cannot carry.

## Consequences

- The studio and the site show the same editor, and a change to the editor reaches both hosts.
- A new prop of `DeckEditor` asks each host for its value in the same change, and a new event asks each host to accept it.
- A feature of the editor that needs a server, such as the list of the pictograms, is read by the host and passed as a prop, which adds a prop for each such reading.
- The edit page of the studio keeps the session, the collaboration, the saves and the publication, and the editor knows none of them.
- When we work on the editor, we write its code in `packages/editor` and its messages in its own locale files; the studio and the site import the modules that `package.json` of the editor lists under `exports`.

## Confirmation

- `eslint.config.js`, in error in the CI: the files of `packages/editor` import nothing of `layers/`, no `#`, `~` or `@` alias of the host, no `nuxt/app`, `ofetch`, `@pinia/colada`, `yjs`, `@hocuspocus/provider` or `y-codemirror.next`, and call no `fetch`, `$fetch`, `useFetch`, `useAsyncData`, `useQuery`, `useCookie`, `useRuntimeConfig`, `WebSocket` or other request function; `packages/editor/src/events.ts` imports `@vignettes/core` and zod; `layers/studio/shared` imports `@vignettes/editor/events` and no other module of the editor; `layers/studio/src` and `site/` import no file of the editor by its path. `test/unit/lint-boundaries.test.ts` checks these rules.
- `test/unit/editor-without-studio.test.ts`, in error in the CI: no file of `packages/editor/src` names a composable, a util or a component of `layers/studio/src`, which Nuxt auto-imports in the editor once the studio extends the layer; no file of `layers/studio/src` or `site/app` uses a composable or a util of the editor without importing it.
- `test/unit/i18n-locales.test.ts`, in error in the CI: each key the editor writes is defined in its messages in each locale, and each key is defined once, in the editor or in the studio. `test/e2e/editor.e2e.ts` fails on a key of the editor that a locale lacks at runtime.
- `test/unit/single-copies.test.ts`, in error in the CI: the root, the editor and the site resolve one copy of `@codemirror/state` and of `reveal.js`.
- `test/unit/studio-events.test.ts`, in error in the CI: each event of the studio and of the editor has a sender.
- The reviewer checks by hand that the editor makes no call through `useNuxtApp().$fetch`, through `navigator.sendBeacon` or through a restricted name redefined in a file, which the lint rules do not see.
