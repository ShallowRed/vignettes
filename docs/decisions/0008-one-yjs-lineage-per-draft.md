---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0008 A draft is a Yjs document with one lineage, which the server writes through one module

## Context and problem

How do we store the draft of a deck that several people edit at once, so that it reloads after a restart and never holds its text twice? Hocuspocus unloads a room when its last editor leaves or the server stops, while a tab keeps its Yjs document and sends it again when it reconnects. Two Yjs documents built apart from the same text merge into a document that holds the text twice.

## Considered options

- The draft as Markdown text. Set aside because a document reloaded from its Yjs state merges with the tabs that hold it, without conflict, and a document rebuilt from a text does not.
- A log of the Yjs updates, compacted from time to time. Set aside because one state, replaced at each store, is enough for the number of people who edit a deck of an instance; a log serves a higher concurrency.
- A seed with a fixed Yjs client identifier, so that the rooms seeded from one text share a history. Set aside because the maintainer of Yjs advises against setting client identifiers ([Yjs forum](https://discuss.yjs.dev/t/initial-offline-value-of-a-shared-document/465/17)).

## Decision

The draft of a deck is the Yjs state of its document, and a publication writes the Markdown of its `Y.Text` as a new version. A draft has one lineage, from its creation to its deletion: `create` of the `DraftStore` port (`packages/core/src/deck/source.ts`) writes the first draft only when the deck has none, and every later write merges into the stored draft. The server writes a draft through `useDraftStore()` and `writeDraftText()` of `layers/studio/server/utils/collab.ts`, the one server module that reads `useStores().drafts`. The `save` of `useDraftStore()` merges a state into the stored draft with `mergeDraftUpdate` of `layers/studio/shared/collab/ydoc.ts`, which refuses an update of another lineage, and `writeDraftText` changes the text of a draft through the room of the deck. The server stores a room seeded from the published version before a client receives it, and closes the connection of a tab whose document comes from another lineage. `ContentRewrites` of `layers/studio/server/db/ports.ts` rewrites stored drafts in their lineage, for the theme rename, the data migrations and the content scripts.

## Consequences

- A draft survives a restart and the departure of every editor, and a tab that reconnects merges into it without doubling its text.
- Publishing reads the Markdown of the draft without a conversion.
- A tab of another lineage applies none of its changes to the room; the editor shows its text for the person to copy and offers to reload. When the store of a room is refused for another lineage, the server keeps the text of the room as a snapshot and closes its connections.
- A script that rewrites a stored draft while its room is open, such as `theme:rename`, writes the stored draft, and the open room keeps its own text until it reloads: a publication from that editor publishes the text of the room.
- We write a new server path that changes a draft through `useDraftStore()`, `writeDraftText()` or `ContentRewrites`, never through the port itself.

## Confirmation

- The `DRAFT_STORE` selectors of `eslint.config.js` refuse a read of `useStores().drafts` in `layers/studio/server/` outside `server/utils/collab.ts`, in error.
- `test/unit/ydoc.test.ts` checks that `mergeDraftUpdate` refuses another lineage, `test/unit/draft-store.test.ts` that `create` writes the first draft only, on each adapter, and `test/unit/collab-store.test.ts` that a room is stored before a client receives it, that two loads which race create one draft, and that a tab of another lineage is closed, in error in the CI.
