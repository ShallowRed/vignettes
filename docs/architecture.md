# Architecture

Vignettes turns Markdown decks into slides. A core without a framework defines what a deck is, a Nuxt module draws it with reveal.js, and a studio adds the catalog, the access rules, the editor and the collaboration. The [decisions](decisions/README.md) give the reasons.

## Layers

- `packages/`: the deck core, the render module and its extensions, the themes, the editor, the exports and the command line, each with its README.
- `layers/studio/`: the application, a Nuxt layer, with its pages in `layers/studio/src/`, its API and storage in `layers/studio/server/`, and in `layers/studio/shared/` the domain that both import as `#shared`.
- The root: an application that extends this layer with its themes and its deployment, as an organisation can do.
- `site/`: the documentation site, generated as static files, with its sandbox.
- `scripts/`: the content and build commands, which mise runs.

## Boundaries

`eslint.config.js` holds the boundaries, and its messages name the place where a change belongs: move the code there and keep the rule ([0010](decisions/0010-packages-and-lint-boundaries.md)). In short:

- `packages/core` and `layers/studio/shared/` know no framework and do no input or output.
- The render module imports no extension, and an extension imports no other.
- The editor reaches no route of its host ([0035](decisions/0035-the-editor-reaches-no-route-of-its-host.md)).
- One module holds each resource: the environment, the host and the space of a request, the database, a draft.

The lint does not see the stylesheets of the interface themes, which `site/` imports by path from `layers/studio/src/assets/css/themes/`.

## From the text to the slides

`resolveDeck()` validates the frontmatter once and gives the configuration of a deck. `splitSlides()` cuts the slides, for the renderer, the editor and the catalog alike. `RevealPresentation` and `MDCRenderer` then draw them.

The pages of the studio render on request. The server reads the decks in a thread of its own, since a heavy one takes the processor for a while ([0036](decisions/0036-the-server-reads-the-decks-in-a-thread.md)).

## Drafts, versions and lifecycle

A deck has one draft, a Yjs document that several people edit through Hocuspocus, and a list of immutable versions. Publishing turns the text of the draft into the version that readers see ([0020](decisions/0020-tolerant-reading-strict-publication.md)). Both hold Markdown ([0011](decisions/0011-markdown-text-is-the-source.md)).

The history also keeps snapshots of the draft, which `snapshotsToDrop()` thins out. Restoring one, or a version, copies it into the draft and keeps the replaced draft as a snapshot.

A frozen deck is served from a static bundle, under the access rules of a live one ([0027](decisions/0027-freezing-a-deck-in-two-gestures.md)).

## Storage

`layers/studio/server/db/ports.ts` declares the stores, and two adapters implement them, PostgreSQL and SQLite ([0002](decisions/0002-storage-behind-ports.md)), each with its migrations. A migration that removes what the previous version uses ships in its own version and joins `MIGRATION_STEPS` ([0044](decisions/0044-a-migration-that-removes-ships-in-its-own-version.md)). An operation that must be atomic is one method of a port. The scripts run these modules in Node without Nuxt, so they import each other by relative path with the extension.

The images, the published themes and the bundles are in an S3 bucket, or on the disk in development. The images of every space but the first can have a bucket of their own ([0047](decisions/0047-the-images-of-the-other-spaces-in-their-own-bucket.md)). The browser reads them through the server, which applies the access rules ([0015](decisions/0015-private-bucket-served-by-the-application.md)).

## Deck origin

A deck runs what its author embeds, so an instance can serve its deck pages from an origin on another registrable domain than the studio ([0003](decisions/0003-separate-deck-origin.md)), with `NUXT_PUBLIC_DECKS_URL` and `NUXT_STUDIO_URL`. `routeSide()` sorts each route by origin, and `test/unit/origins.test.ts` fails on a new route until it is sorted.

The session of the studio does not exist on the deck origin. A signed-in person reads a private deck there with a view pass: the studio redirects with a ticket of one minute, which `/deck-pass` exchanges for a cookie.

The separation has two limits. The editor previews a deck on the origin of the studio, with the session of the person who edits. The decks share the cookies of their origin, so a script of one can use the pass and the passwords given for the others.

## Spaces

A space holds its decks, folders, grants and members. Accounts and personal tokens belong to the instance, and a membership gives an account its role in a space ([0039](decisions/0039-an-instance-serves-several-spaces-from-one-database.md), [0041](decisions/0041-an-account-belongs-to-the-instance-and-joins-spaces.md)).

PostgreSQL filters the rows of a space by row security ([0040](decisions/0040-the-database-filters-the-rows-of-a-space.md)), which leaves three rules to follow:

- A migration that adds a table of a space enables and forces its row security, and creates its policy.
- A migration that reads or writes rows of a space sets `vignettes.space` first.
- What the server keeps outside the database, such as a room, a cookie or the key of an image, names the space.

A middleware opens the space of a request. An application that extends the layer has its middlewares run first: they wrap their work in `withSpace((await spaceOfRequest(event)).id, work)`.

With `NUXT_SPACE_ADDRESSES=1`, the studio names the space in its path, and each space has its own deck host ([0042](decisions/0042-the-decks-of-a-space-on-a-subdomain-of-the-deck-origin.md)). The server takes the name out of the path before it routes the request. The first space keeps what an instance has once: the frozen bundles, the files of the content directory, the content token and the acceptance kit.

With `NUXT_SPACE_SIGNUP=1`, an account with a verified address creates its spaces ([0046](decisions/0046-a-person-creates-their-spaces.md)), and `openingRefusal()` holds the conditions. From `/account`, a person closes a space they own, or their account ([access.md](access.md#closing)): the stores lock the rows of the spaces by increasing id, then those of the accounts, so that two changes at the same time neither deadlock nor leave a space without an owner.

With `NUXT_SPACE_PURGE`, the Nitro task `spaces:purge` erases twice a day what people closed more than `CLOSING_DAYS` ago ([0048](decisions/0048-the-server-erases-the-closed-spaces-itself.md)). `PurgeStore` reads its conditions again under the locks of a reopening, in the transaction that deletes the rows. The row of the space stays, with the date in `purging_at`: `lockSpace()` refuses it from then on, so a transaction that adds a row to a space calls it, or adds a row that names a deck, which the erasure deletes. The images go `MEDIA_KEPT_DAYS` later.

A space can have a limit of decks and of image weight. `reserveDecks()` locks the row of the space before it inserts a deck: a transaction that already holds a row of `decks` and asks for that lock would deadlock.

## One process

An instance runs one server process ([0004](decisions/0004-one-process-per-instance.md)), which keeps in memory the open documents, the editors since the last snapshot, the rate limits, the redeemed deck tickets, and the queue and the results of the readings. With a second one, two people could edit one deck in two documents that never merge.

## Extending the format

- A theme is a directory with a manifest and an SCSS entry: [theme-system.md](theme-system.md).
- A component is a Vue file, declared with `registerDeckComponents()`.
- An extension declares its components, its media schemes, a key of the frontmatter and its checks with `registerDeckExtension()` ([README of the core](../packages/core/README.md#extensions)).

A component or an extension registers in a plugin of the application, in a Nitro plugin and in `layers/studio/server/reading/register-format.ts`, for the reading thread. A check also registers in `registerKnownComponents()` of the command line.

## Features on trial

`TRIAL_FEATURES` lists the features that open with the acceptance kit, or on an instance that names them in `NUXT_TRIALS` ([0017](decisions/0017-features-on-trial-per-environment.md)). A component asks `useTrial()`, and a feature leaves the list when it ships to everyone.

## Telemetry

An instance sends its audience to Umami and its errors to GlitchTip when its variables name them ([0013](decisions/0013-self-hosted-audience-and-error-tracking.md)). An event of the studio leaves once an action succeeds, without an identifier of the person ([0014](decisions/0014-studio-events-without-person-identifier.md)): `layers/studio/shared/telemetry/events.ts` declares them. To offer an action elsewhere, add a value to its `via`; for another meaning, declare another event.
