---
status: proposed
date: 2026-12-01
decision-makers: Lucas Poulain
---

# 0024 An instance whose router limits queued requests serves its app files from a static bucket

## Context and problem

Where does a Scalingo instance serve its app files from, when its router refuses the requests a page sends at once? The Scalingo router queues at most 50 requests per web container and answers 503 beyond ([routing](https://doc.scalingo.com/platform/networking/public/routing)), and a first visit to a studio or deck page asks for 70 to 90 files of `/_nuxt` on one HTTP/2 connection. An instance runs one container ([0004](0004-one-process-per-instance.md)).

## Considered options

- A second web container, which doubles the queue. Set aside by 0004.
- Fewer, larger app files, by the chunk options of Rolldown. Set aside as the fix because two visitors who open a page together still pass 50 requests, and the options are experimental.
- A CDN in front of the instance, such as Cloudflare. Set aside because it moves the DNS of the instance to another provider, whereas a bucket of the instance's own object storage serves the same files.

## Decision

This decision amends the consequence of 0004 on the router. An instance whose router limits the requests a container queues serves its app files, the files of `.output/public/_nuxt` and `.output/public/_fonts` and the fonts of the public folder that the stylesheets of the build name (`themes/dsfr/fonts`), from a public bucket, its static bucket, whose address `NUXT_APP_CDN_URL` gives to the build and to the server (`app.cdnURL`). The build writes the app files there and deletes none, and the container checks before it starts that the bucket holds its build. An instance without `NUXT_APP_CDN_URL` serves its app files itself. We revise this decision when a page of such an instance still fails to load: a 503 in the statistics of the Scalingo router, or a module that fails to load in GlitchTip.

## Consequences

- A first visit sends its page and its API requests to the container, and its app files to the bucket, which has no request queue.
- The policy of a page names the build directory of the static bucket in `default-src`, `script-src`, `style-src`, `font-src` and `connect-src`, and its fonts directories in `font-src`.
- The static bucket holds the files of the interface, the fonts of `themes/dsfr/fonts` included, and the loaded files of the published frozen bundles under their secret paths ([0025](0025-published-bundle-files-under-a-secret-path.md)). Uploaded media, the pages and sources of the bundles and the published themes stay in the private bucket that the application serves ([0015](0015-private-bucket-served-by-the-application.md)).
- The instance depends on the static bucket to show a page. The bucket keeps every build, so a page opened on an earlier build still finds its files, and grows with each deployment.
- Scalingo gives the build key of the bucket to the container as well: a code run in the container could rewrite an app file, which browsers keep a year. The policy of the bucket gives that key no right to delete.
- We set `NUXT_APP_CDN_URL` and the bucket keys together and deploy at once: Nuxt reads the variable at build time and at run time. We undo it by removing the variable and deploying, since a restart keeps the value of the build.

## Confirmation

- `test/unit/security-headers.test.ts` checks the policy of a page with and without a static url, `test/unit/static-push.test.ts` the headers and the absence of deletion, `test/unit/static-check.test.ts` the check before the start, in error in the CI.
- `mise run measure:visit` counts, after a deployment, the requests a first visit sends to the container and those that fail, by hand.
