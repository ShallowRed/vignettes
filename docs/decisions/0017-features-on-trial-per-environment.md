---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0017 A feature on trial opens in development and on staging, through one list

## Context and problem

How do we merge a feature into `main` and deploy it while its authors judge that it is not ready for the people of a production instance? Every instance runs the code of `main` or of `staging`, and we try a feature in the studio of staging and in a local studio before people use it.

## Decision

`TRIAL_FEATURES` of `layers/studio/shared/trials/index.ts` lists the features on trial. `layers/studio/server/plugins/trials.ts` opens every feature of the list where the acceptance kit opens, as `isRecetteEnabled()` of `server/utils/recette.ts` tells: in development, and on an instance that sets `NUXT_RECETTE_ENABLED=1`. The server of the page puts the open features in `event.context.trials`, and the studio reads them with `useTrial(feature)` of `layers/studio/src/composables/useTrial.ts`. A feature leaves the list when it ships to everyone, and we then remove its calls to `useTrial`.

## Consequences

- Production runs the code of a feature on trial with the commands of that feature hidden in the studio. No server route reads `event.context.trials`, so a route that a feature on trial adds answers on every instance.
- Every feature of the list opens or closes together on an instance; no variable opens one feature alone.
- The static site of the documentation has no server to read the list: its build from `staging` opens the menu of interface themes with `NUXT_PUBLIC_UI_TRIALS` (`.github/workflows/checks.yml`).
- The end-to-end tests of a feature on trial run on the test server that sets `NUXT_RECETTE_ENABLED` (`playwright.config.ts`).
- When a feature leaves the list, the type check points to each `useTrial` call that names it, and we update the documentation of the site that describes it.

## Confirmation

- `pnpm exec nuxi typecheck` refuses a call to `useTrial` with a name absent from `TRIAL_FEATURES`, in error in the CI.
- No test checks that the plugin closes the features on an instance without the acceptance kit: the reviewer checks by hand that each command of a new feature on trial reads `useTrial`.

## Open questions

- Do we keep the variable of the site, `NUXT_PUBLIC_UI_TRIALS`, as a second way to open a feature, or does the site read the list of the studio?
