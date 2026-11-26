---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0010 The repository is split into packages and a studio layer, whose boundaries are lint rules

## Context and problem

How do we split the code so that the deck engine installs in any Nuxt application, an organisation extends the studio, and an import that crosses a boundary fails before review? The deck core runs on the client, on the server and in a command, the PowerPoint writer runs in the browser and in Node, and the domain of the studio runs on the client and on the server, so each imports only modules that run in all of these places.

## Considered options

- The collaboration and the database as packages of their own. Set aside because nobody would reuse a draft store on a database without the rest of the studio, and a port is enough to change an adapter ([0002](0002-storage-behind-ports.md)).

## Decision

The repository holds three kinds of code. `packages/` holds workspace packages that know nothing of an instance: a library when it needs no Nuxt, such as `@vignettes/core`, `@vignettes/pptx` or the themes, and a Nuxt module when it installs a capability in a Nuxt application, such as `@vignettes/nuxt`, `@vignettes/schemas` and `@vignettes/storybook`. `layers/studio/` is the studio, a Nuxt layer that an organisation's application extends. The root is one such application.

We write each boundary between modules as a rule of `eslint.config.js`, in error, whose message names the module where the code belongs. When a rule fires, we move the code to the place it names and keep the rule. `@vignettes/nuxt` exposes the entry points of its `exports`, and its slide helpers stay out of the auto-imports. The rules are in `eslint.config.js`, the section Boundaries of [AGENTS.md](../../AGENTS.md#boundaries) lists them, and the decisions that set a boundary state its rule: [0002](0002-storage-behind-ports.md), [0008](0008-one-yjs-lineage-per-draft.md), [0012](0012-powerpoint-export-in-the-browser.md), [0013](0013-self-hosted-audience-and-error-tracking.md) and [0014](0014-studio-events-without-person-identifier.md).

## Consequences

- A package installs in another Nuxt application without the studio: the site of the project installs the render module and the two extension modules.
- An import across a boundary fails the lint with the name of the module to use, before any review.
- A new package or a new boundary comes with its block of `eslint.config.js` in the same pull request.

## Confirmation

- `pnpm lint` runs `eslint .` in the checks of `.github/workflows/checks.yml`, in error in the CI.
- `pnpm exec nuxi typecheck` refuses an import of `@vignettes/nuxt` outside its `exports`, in error in the CI.
- The reviewer checks by hand a boundary that no rule holds.

## Open questions

- `site/nuxt.config.ts` imports `layers/studio/src/utils/ui-themes.ts` by a relative path, and no rule bounds what the site reads from the studio layer.
