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

The repository holds three kinds of code. `packages/` holds workspace packages that know nothing of an instance: a library when it needs no Nuxt, such as `@vignettes/core`, `@vignettes/pptx` or the themes, and a Nuxt module when it installs a capability in a Nuxt application, such as `@vignettes/nuxt`, `@vignettes/schemas` and `@vignettes/storybook`. `layers/studio/` is the studio, a Nuxt layer that an organisation's application extends. The root is one such application. `site/` is the documentation site, which reads the modules of the studio layer that the section Boundaries of [architecture.md](../architecture.md#boundaries) names.

We write each boundary between modules as a rule of `eslint.config.js`, in error, whose message names the module where the code belongs. When a rule fires, we move the code to the place it names and keep the rule. `@vignettes/nuxt` exposes the entry points of its `exports`, and its slide helpers stay out of the auto-imports. The section Boundaries of [architecture.md](../architecture.md#boundaries) lists the rules, and each decision that sets a boundary states its rule in its Confirmation section.

## Consequences

- A package installs in another Nuxt application without the studio: the site of the project installs the render module and the two extension modules.
- An import across a boundary fails the lint with the name of the module to use, before any review.
- A new package or a new boundary comes with its block of `eslint.config.js` in the same pull request.

## Confirmation

- `pnpm lint` runs `eslint .` in the checks of `.github/workflows/checks.yml`, in error in the CI.
- The boundaries on imports are options of `node/no-restricted-import` (eslint-plugin-n), in error, which reads `import`, `export … from` and `import()` of a literal, and compares the file a relative path reaches with the paths of the boundary. `test/unit/lint-boundaries.test.ts`, run by `pnpm test` in the CI, lints for each boundary an import it refuses, written by name, by relative path or with `import()`, and the imports the boundaries allow.
- `pnpm exec nuxi typecheck` refuses an import of `@vignettes/nuxt` outside its `exports`, in error in the CI.
- The reviewer checks by hand a boundary that no rule holds.
