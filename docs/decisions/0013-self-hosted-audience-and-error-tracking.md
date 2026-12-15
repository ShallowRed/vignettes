---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0013 We measure the audience with Umami and track errors with GlitchTip, hosted by the operator

## Context and problem

Which services receive the page views and the errors of an instance? We read the errors of an instance outside the logs of its platform, and we count the visits of the studio, of the public decks and of the documentation site. The policy of a rendered page loads no script from another origin ([api-routes.md](../api-routes.md)), and the privacy page of each instance states what is measured and how long it is kept.

## Considered options

- Hosted services for the audience and the errors. Set aside because the page views and the errors would leave the server of the operator, and each service would need a subscription.

## Decision

An instance sends its page views and the events of the studio to Umami, and its errors to GlitchTip, both run by the operator of the instance. We expect Umami to count the pages of the studio, the public decks and the pages of the documentation site, without a cookie, and GlitchTip to receive the errors of the studio and of the deck pages, on the side of the browser and of the server. We hold the choice of these two tools as a trial: both are quick to set up and already tested on other projects. We revise it if keeping them up takes more time than they give back, if an organisation that runs an instance requires other tools or another host, or if they fail to give us a quick enough loop from what people do and meet to a change of the studio. Each service is optional: an instance without its variables (`NUXT_PUBLIC_UMAMI_*`, `NUXT_PUBLIC_ERROR_TRACKING_*`, listed in the [README](../../README.md)) sends nothing to it.

The code reaches each service through one module. `layers/studio/src/utils/page-view.ts` posts to the [sending API of Umami](https://docs.umami.is/docs/api/sending-stats) and loads no script of Umami. `layers/studio/sentry.client.config.ts` and `layers/studio/sentry.server.config.ts` read `@sentry/nuxt`, whose events GlitchTip receives as a [service compatible with the Sentry SDKs](https://glitchtip.com/sdkdocs), and each error goes through `scrubErrorEvent` of `layers/studio/shared/error-tracking.ts`.

## Consequences

- The page views and the errors stay on a server of the operator, and the privacy page names the services and their periods of retention.
- The operator hosts, updates and purges two more services, beside the instance.
- The `connect-src` of a page holds the origins of the two services, and its `script-src` holds none.
- The errors that `useSlideErrorBoundary` catches in the rendering of a slide stay out of GlitchTip: typing in the editor could raise one at each character, and `packages/nuxt` depends on no service.
- A change of tool touches the two configuration files of the SDK and `page-view.ts`.

## Confirmation

- The `ERROR_TRACKING_SDK` pattern of `eslint.config.js` refuses, in error, an import of `@sentry/*` outside the two configuration files, and the `UMAMI_SENDER` pattern refuses an import of `sendToUmami` outside `useStudioEvent.ts` and, in the site, the page views plugin and `useSandboxEvent.ts`.
- `test/unit/error-tracking.test.ts` checks what `scrubErrorEvent` removes and the options of the SDK, and `test/unit/security-headers.test.ts` the origins of the services that the page policy allows, in error in the CI.
- No check reads which services an instance sets: we set them when we deploy the instance, following the guide of its platform.
