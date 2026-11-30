---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0018 The plugins for agents are published from this repository, with references written from their sources

## Context and problem

Where do the plugins that teach an agent to write a deck or a theme live, so that a person outside the project installs them and their references follow the format and the components of the code? A plugin is installed in other projects, where this repository is out of reach, so it carries its own copy of what it describes. The format is defined in the core ([0001](0001-deck-format-in-the-core.md)), and the components and the theme packages are documented in their README.

## Considered options

- A public repository of its own, `ShallowRed/vignettes-plugins`, into which a workflow copies the deck plugin after each push to `main`. Set aside because this repository is public, so anyone installs the plugins from it ([pull request 13](https://github.com/ShallowRed/vignettes/pull/13)), and the mirror cost more than it gave: a deploy key kept in Infisical and read by the workflow, a workflow, a script and a test to maintain, and a copy of the deck plugin alone, so the theme plugin had no public place.

## Decision

This repository declares the marketplace `vignettes` in `.claude-plugin/marketplace.json`, which lists `vignettes-decks` and `vignettes-themes` from `plugins/`. A person installs a plugin with `/plugin marketplace add ShallowRed/vignettes` then `/plugin install`, or a skill with `gh skill install ShallowRed/vignettes`, as [plugins/README.md](../../plugins/README.md) gives. We write the `SKILL.md` of each skill and `writing.md` by hand. `scripts/deck-plugin.ts` writes the other references: `format.md` from the schema, the annotations, the layouts and the components of `@vignettes/core` and of the extension packages, `control-deck.md` from `examples/controle-du-theme.md`, and copies of the README of `packages/nuxt`, `packages/schemas`, `packages/storybook`, `packages/theme-kit`, `packages/theme-dsfr` and of `docs/theme-system.md`. Each generated file opens with a comment that says so, and the copy of a file names that file.

## Consequences

- A push to `main` that changes a plugin reaches the people who update the marketplace, with no other step.
- A change of the format or of a source README changes the plugin in the same pull request: we run `node scripts/deck-plugin.ts` (`mise run deck:plugin`) and commit the references it writes.
- A generated reference is edited through its source; a change made in the reference alone fails the test.

## Confirmation

- `test/unit/deck-plugin.test.ts` fails, in error in the CI, while a reference of `plugins/` differs from what `deckPluginFiles` writes from its sources.
- No test reads `.claude-plugin/marketplace.json` or the `plugin.json` of each plugin: the reviewer checks by hand that a new plugin is listed in the marketplace, and that the text written by hand follows the code.
