---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0011 The Markdown text of a deck is the one source of every editing mode

## Context and problem

What does a mode of the editor read and write, when an author edits a deck by another way than its text? The draft of a deck is one `Y.Text` that several people edit together, a publication stores its Markdown in `deck_versions`, and the parsers of the core read that Markdown. The visual modes of the editor, the outline and the edit on the slide, let an author change a deck without reading its syntax.

## Considered options

- A block editor such as BlockNote, whose document is a `Y.XmlFragment` that y-prosemirror binds. Set aside because a publication would then convert that structure into Markdown, while the `Y.Text` of the text editor is already the Markdown that the parsers read.

## Decision

Every editing mode reads the Markdown text of the deck and writes into it. A gesture of a visual mode rewrites a range of that text, as a transaction of the CodeMirror view of the text editor, so that it reaches the draft by the path of a change typed in the text; it creates no other Yjs type and stores nothing of its own. The core gives the ranges and the rewrites: `packages/core/src/deck/text-edits.ts`, `typed-text.ts` for a text typed outside the source, and `outline.ts` for the edits of the outline.

## Consequences

- An author sees a gesture of a visual mode in the text at once, and undoes it with the history of the editor, as a change typed in the text.
- Two people who edit the same deck in two modes edit one text, and the collaboration of Yjs merges their changes.
- A visual mode writes only what the text can say: a gesture with no form in the format waits for a rule of the format in the core ([0001](0001-deck-format-in-the-core.md)).
- We revise this decision if an editing mode needs a document that the Markdown text cannot hold, and the lint rule changes with it.
- A new mode needs a lossless reading of the text and a rewrite of its ranges, both in the core, with their tests, and writes its changes through `history.write` of `useEditorHistory.ts`, as `EditorOutline.vue` and `usePreviewSource.ts` do.

## Confirmation

- `test/unit/deck-outline.test.ts` and `test/unit/typed-text.test.ts` check, in error in the CI, that the edits of the outline and a text typed on a slide rewrite their ranges and leave the rest of the deck as written.
- `eslint.config.js` refuses, in error in the CI, an import of `@tiptap/extension-collaboration`, `@tiptap/y-tiptap` or `y-prosemirror`, which bind an editor to a Yjs structure other than the text. The reviewer checks by hand that a mode creates no such structure directly, such as a `Y.XmlFragment`, and writes through the CodeMirror view.
