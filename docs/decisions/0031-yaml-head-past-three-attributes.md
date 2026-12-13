---
status: proposed
date: 2026-12-12
decision-makers: Lucas Poulain
---

# 0031 The editor writes a YAML head past three attributes

## Context and problem

When does the studio write the attributes of a component in a YAML head between two `---` lines, and when between braces on its opening line? A block reads both forms, and a deck written with braces stays valid. A head takes at least three lines, and a snippet nested in a `::Scheme` or a `::Sequence` repeats them for each node.

## Considered options

- A head from three attributes. Set aside because fourteen more snippets of the "Insert" menu take a head, among them the nodes, links and actors of the schemes and sequences, each on five lines at least.
- A head from two attributes. Set aside for the same reason, with nine more snippets, among them `::Quote` and `::Image`.
- A head for the annotations, such as `:layout`. Set aside on trial: a slide carries a few annotations, which stay readable on one line.

## Decision

Past `MAX_INLINE_ATTRIBUTES` of `packages/core/src/deck/attributes.ts`, three, the snippets of the "Insert" menu and the "Properties" panel write the attributes of a block in a YAML head. A block that already has a head and keeps braces, or that already writes more than three attributes in its braces, keeps its form. An annotation and an inline component keep their braces. We hold the threshold on trial, as Lucas said on 2026-12-12: « On commence simple et on revisera ensuite ». Authors who find a head too long for a block of four attributes, or an annotation hard to read on one line, would make us revise it.

## Consequences

- `::Message` and `::StoryFrame` are inserted with a head, and the generated references show them in that form.
- The "Properties" panel moves the braces of a block to a head when it adds a fourth attribute, and leaves the braces of a block that already writes more than three, unless the braces write a class, an object or a binding.

## Confirmation

- `test/unit/editor-reference.test.ts` checks, in error in the CI, that a snippet past three attributes writes a head and an inline one writes braces.
- `test/unit/editor-properties.test.ts` checks, in error in the CI, that the panel moves the braces to a head past three attributes and keeps the braces of a block that already has a head.
