---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0017 A feature on trial opens where the acceptance kit opens and on the instances that name it

## Context and problem

How do we merge a feature into `main` and deploy it while its authors judge that it is not ready for the people of a production instance? Every instance runs the code of `main` or of `staging`, and we try a feature in the studio of staging and in a local studio before people use it.

## Decision

`TRIAL_FEATURES` of `layers/studio/shared/trials/index.ts` lists the features on trial. `layers/studio/server/plugins/trials.ts` opens every feature of the list where the acceptance kit opens, as `isRecetteEnabled()` of `server/utils/recette.ts` tells: in development, and on an instance that sets `NUXT_RECETTE_ENABLED=1`. Another instance, such as the one of an organisation that tries a feature before the others, opens the features of the list that its variable `NUXT_TRIALS` names: `serverConfig()` reads it with `readTrials` of `layers/studio/shared/trials/index.ts`. The server of the page puts the open features in `event.context.trials`, and the studio reads them with `useTrial(feature)` of `layers/studio/src/composables/useTrial.ts`. A feature leaves the list when it ships to everyone, and we then remove its calls to `useTrial`.

## Consequences

- An instance runs the code of a feature on trial with the commands of that feature hidden where the feature is closed. A server route that a feature on trial adds reads `event.context.trials` and answers 404 where the feature is closed.
- An instance with the acceptance kit opens every feature of the list, and another instance opens only the features it names.
- The static site of the documentation has no server to read the list: its build from `staging` opens the menu of interface themes with `NUXT_PUBLIC_UI_TRIALS` (`.github/workflows/checks.yml`). Nothing ties this variable to the list: when `ui-themes` leaves the list, we remove the variable and the code of the site that reads it.
- The end-to-end tests of a feature on trial run on the test server that sets `NUXT_RECETTE_ENABLED` (`playwright.config.ts`).
- When a feature leaves the list, the type check points to each `useTrial` call that names it, and we update the documentation of the site that describes it.

## Confirmation

- `pnpm exec nuxi typecheck` refuses a call to `useTrial` with a name absent from `TRIAL_FEATURES`, in error in the CI.
- `test/unit/trials.test.ts` checks that `readTrials` opens the features that `NUXT_TRIALS` names, and nothing outside the list, in error in the CI.
- No test checks that the plugin closes the features on an instance without the acceptance kit: the reviewer checks by hand that each command of a new feature on trial reads `useTrial`, and each route it adds reads `event.context.trials`.
