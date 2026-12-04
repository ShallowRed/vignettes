---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0021 A set of common components holds on every instance, and we extend the language by theme, by composition and by component in code

## Context and problem

How does the deck language stay open to extension while a deck written on one instance renders on another? Each organisation has its own instance ([0009](0009-one-instance-per-organisation.md)), and decks circulate as `.md` files between instances and outside them. The parsers, the editor and `checkDeck` read the components of a deck from the registry of the core ([0001](0001-deck-format-in-the-core.md)).

## Decision

The central system of the language holds the reading of the text, the registry of the components (`registerDeckComponents` and `deckComponents` of `packages/core/src/deck/components.ts`) and the contract of a component (`DeckComponent` in the same file). A set of common components is guaranteed on every instance. A common component can come from a package that registers it in its Nuxt plugin, as `@vignettes/schemas` and `@vignettes/storybook` register theirs. [0026](0026-extensions-add-media-schemes-a-key-and-checks.md) amends this decision: a package declares, with `registerDeckExtension`, its media schemes, its frontmatter key and its checks beside its components.

We extend the language in three kinds of ways:

- a theme, which changes how a deck renders ([docs/theme-system.md](../theme-system.md));
- a composition, a named assembly of common components, written as data;
- a component in code, a Vue component that a package or an instance registers with its declaration as data.

A component in code is the one kind of extension that ties a deck to its instance. On an instance that does not register it, the deck renders its content with a visible signal ([0020](0020-tolerant-reading-strict-publication.md)).

## Consequences

- A deck written with common components and compositions renders on every instance; a deck that uses a component in code renders in full on the instances that register it.
- We rename or retire a common component as an earlier form of the format, as [0019](0019-graded-deprecation-of-earlier-forms.md) decides.
- A composition is data, so `checkDeck` and the editor can read it without running code. The W3C gives this reason in its [rule of least power](https://www.w3.org/2001/tag/doc/leastPower.html): a program can analyse information written in a simple declarative form.
- When we add an extension, the pull request names its kind.

## Confirmation

- No check lists the common components or reads whether an instance registers them. The pull request that writes the list adds a test that checks it against the registry, and the pull request that adds the compositions adds a test that `checkDeck` reads one, both in error in the CI.
- The reviewer checks by hand the kind of a new extension.

## Open questions

- Which components form the common set, where we write its list, and whether the components of `@vignettes/schemas` and `@vignettes/storybook` belong to it.
- The format of a composition: where an author or an instance writes it, and how a deck names it.
- How we judge whether a need can be met by a composition of common components before we write a component in code.
