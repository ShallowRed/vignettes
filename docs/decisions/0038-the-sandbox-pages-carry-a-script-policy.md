---
status: proposed
date: 2026-12-18
decision-makers: Lucas Poulain
---

# 0038 The pages of the sandbox carry a content security policy that limits their scripts

## Context and problem

Which scripts and requests may the pages of the sandbox run? They show, on the origin of the site, a deck and images that anyone may have written, an archive from another person included. The site is generated as static files, which Caddy serves without any header that Nitro writes.

## Considered options

- A policy that limits the requests alone, written in a meta element by `useHead`. Set aside by Lucas on 2026-12-14, who asked that the policy limit the scripts too: a meta element written that way does not know the hashes of the inline scripts of the generated pages.
- A policy that limits the images and the frames a deck loads from other sites. Set aside by Lucas on 2026-12-14, so that a deck loads its images and frames as in the studio.
- A script that turns off the compiled path of zod (`globalThis.__zod_globalConfig = { jitless: true }`) in place of `'unsafe-eval'`. Set aside by Lucas on 2026-12-14: this name is internal to zod, and the studio already allows `'unsafe-eval'` for the same reason.

## Decision

The pages of the sandbox, `/fr/bac-a-sable/**` and `/en/playground/**`, carry a content security policy in a meta element, which [Nuxt Security](https://nuxt-security.vercel.app/) writes from `routeRules` of `site/nuxt.config.ts` with the hashes of their inline scripts (`ssg.hashScripts`). `script-src` allows the files of the site, these hashes, those of the speaker view of Reveal, the compilation of WebAssembly and `'unsafe-eval'`; `connect-src` allows the site, the `blob:` addresses of the page and the host of Umami; `worker-src` allows the site and the `blob:` addresses; `base-uri` and `object-src` allow nothing; `img-src` and `frame-src` are left out. `SANDBOX_POLICY` of `site/nuxt.config.ts` holds the directives. The other pages of the site carry no policy, and every other function of Nuxt Security is off on the whole site.

We use Nuxt Security for one thing: the meta element of a policy, and the hashes of the inline scripts of a generated page.

## Consequences

- A script injected into a page of the sandbox runs only if its hash or its address is allowed. MDC already removes the event attributes, the `<script>` elements and the `javascript:` links of a deck.
- The images by address and the frames of a deck reach their hosts, with the address of the person who opens it: a deck from another person can make the browser reach a host of its choice. The privacy page of the site says so.
- A new inline script, a new host of requests or a new kind of worker on these pages needs its source in the policy.
- The policy of the studio stays apart (`pagePolicy` of `layers/studio/server/utils/security-headers.ts`), since the studio writes its headers itself.
- The site depends on one module more. From version 2.6, Nuxt Security needs Node 24, under which the tests of the repository fail (`mise.toml`).

## Confirmation

- `test/unit/site-security.test.ts`, in error in the CI: every header and every function of Nuxt Security is off outside the sandbox, and the rule of the sandbox sets the content security policy alone.
- `test/e2e/site/sandbox.e2e.ts`, in error in the CI: each generated page of the sandbox carries the directives of its policy, with the hash of each of its inline scripts.
- `test/e2e/site/docs.e2e.ts`, in error in the CI: a page of the documentation carries no policy.

## Open questions

- Do we hold the choice of Nuxt Security as firm or on trial, and what would make us revise it besides the move to Node 24?
