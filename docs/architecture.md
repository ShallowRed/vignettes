# Architecture

Vignettes turns Markdown decks into slides. A core without a framework defines what a deck is, a Nuxt module draws it with reveal.js, and a studio adds the catalog, the access rules, the editor and the collaboration around it. The [decisions](decisions/README.md) give the reasons of the choices this page describes.

## Layers

- `packages/` holds the units that know nothing of an instance: the deck core, the render module and its extensions, the themes, the editor, the exports and the command line. The README of each package describes it.
- `layers/studio/` is the application, a Nuxt layer: `layers/studio/src/` for the pages, `layers/studio/server/` for the API and the storage, `layers/studio/shared/` for the domain that both import through `#shared`.
- The root is an application that extends the layer, with its themes in `themes/` and its deployment. An organisation that builds its own application does the same.
- `site/` is the documentation site, generated as static files. It installs the render module and the extensions, so that its pages show live decks, and the editor, for its sandbox.
- `scripts/` holds the content and build commands, which mise runs, and `test/` the unit and browser tests.

Inside `layers/studio`, a file imports another by relative path, since `~` names the source directory of the application that extends the layer.

## Boundaries

`eslint.config.js` checks these boundaries, and each message names the place where a change belongs ([0010](decisions/0010-packages-and-lint-boundaries.md)). When a rule fires, move the code there and keep the rule.

### Packages

- `packages/core` depends on no framework and does no input or output. It declares ports, such as `ContentSource` and `DeckParser`, that the other layers implement.
- `packages/nuxt` is the one package that reads `@nuxtjs/mdc`. It imports no extension.
- An extension, `packages/charts`, `packages/schemas` or `packages/storybook`, imports the core and the render module, and no other extension. The files that the command line reads from it import the core alone, or with the parsing libraries of the charts.
- `packages/pptx` and `packages/archive` run in a browser and in Node, and reach no resource themselves: the host gives them the images and the fonts.
- `packages/editor` reaches no route of its host, which passes what it reads from a server as props ([0035](decisions/0035-the-editor-reaches-no-route-of-its-host.md)). Its events, in `packages/editor/src/events.ts`, are readable without Vue.
- `packages/cli` is built into one file and imports nothing of `layers/`. One module of `packages/cli/src` holds each resource: the environment, the output, the questions, the keyring, the files and the network.
- `site/` reads three script modules of the studio, `ui-themes.ts`, `page-view.ts` and `VignettesIcon.vue`, and the stylesheets of its interface themes. The lint checks the scripts, and the reviewer the stylesheets.

An import reaches a package through the `exports` of its `package.json`.

### Studio

- `layers/studio/shared/` imports no framework, no I/O module and no render module, and reads no environment variable. Yjs stays in `layers/studio/shared/collab`.
- `layers/studio/server/` reads its configuration through `serverConfig()`, the host of a request through `layers/studio/server/utils/deck-origin.ts`, and the current space through `layers/studio/server/utils/space.ts`.
- The database drivers and drizzle-orm stay in the two adapters of `layers/studio/server/db/`. The other modules read the ports of `layers/studio/server/db/ports.ts` through `useStores()`.
- A draft is written through `useDraftStore()` and `writeDraftText()` of `layers/studio/server/utils/collab.ts`, which keep its Yjs lineage ([0008](decisions/0008-one-yjs-lineage-per-draft.md)). `ContentRewrites` rewrites stored drafts in their lineage for the migrations and the content scripts.

## From the text to the slides

`resolveDeck()` of `@vignettes/core/deck` answers what the configuration of a deck is. It validates the frontmatter once, against the schema of the core and of the registered extensions, and returns the metadata, the body and the origin of each value.

`splitSlides()` finds the boundaries of the slides, for the parsers, the editor and the catalog alike. Two parsers, by separators or by headings, then turn the body into slides, which the `PARSERS` registry of the render module holds. `RevealPresentation` and `MDCRenderer` draw them, and Reveal starts in the browser. The [README of the render module](../packages/nuxt/README.md) describes the format.

Every page of the studio renders on request, since the catalog and the decks depend on the session and on the database. Reading a deck can take the processor for a while, so the server reads it in a thread of its own ([0036](decisions/0036-the-server-reads-the-decks-in-a-thread.md)): `layers/studio/server/reading/` holds the code of that thread, and `layers/studio/server/utils/deck-reading.ts` opens it. The thread has its own registry of components, so a component registers in a Nitro plugin and in `layers/studio/server/reading/register-format.ts`.

## Drafts, versions and lifecycle

A deck has one draft, a Yjs document that several people edit through Hocuspocus, and a list of immutable versions. Publishing turns the text of the draft into a new version, the one that readers see ([0020](decisions/0020-tolerant-reading-strict-publication.md)). Both the draft and a version hold Markdown text, which every editing mode writes ([0011](decisions/0011-markdown-text-is-the-source.md)).

The history also keeps snapshots of the draft: at most one every five minutes while people edit, one when the last editor leaves, and one on demand with a label. `snapshotsToDrop()` keeps all those of the last day, then one per hour for a month, then one per day, and up to 100 labelled ones. Restoring copies a version or a snapshot into the draft, and keeps the replaced draft as a snapshot.

Decks that are variants of one presentation share a `family`, which stays inside one folder, and a deck names its replacement in `supersededBy`.

A frozen deck is served from a static bundle, under the access rules of a live one ([0027](decisions/0027-freezing-a-deck-in-two-gestures.md)). `BUNDLE_ONLY_SLUG` builds the application for that one deck. `layers/studio/server/utils/frozen-bundle.ts` reads the bundles, and `layers/studio/server/utils/deck-lifecycle.ts` changes the state of the deck. Instances that share a bucket share its bundles.

## Storage

`layers/studio/server/db/ports.ts` declares one interface per store, without a driver ([0002](decisions/0002-storage-behind-ports.md)). A method returns a promise, and an operation that must be atomic is one method, which the adapter runs in one transaction. Two adapters implement the ports, each with its schema and its migrations: PostgreSQL, on a server or in the process through PGlite, and SQLite. Both give the same names to their tables and columns. The rules they share, such as the retention of the snapshots, are beside the ports.

`readDatabaseConfig()` chooses the database from the environment, and `openDatabase()` opens it for the server, `openDatabaseFile()` for a script. At boot, `databaseReady()` applies the migrations while the requests wait. A WebSocket upgrade and a boot plugin skip that wait, and call it themselves. The modules of `layers/studio/server/db/` import each other by relative path with their extension, so that Node runs them without Nuxt.

The uploaded images, the published themes and the bundles are in an S3 bucket, or on the disk in development. The browser reads them through the server, which applies the access rules ([0015](decisions/0015-private-bucket-served-by-the-application.md)).

## Deck origin

A deck runs what its author embeds, so an instance can serve its deck pages from an origin on another registrable domain than the studio ([0003](decisions/0003-separate-deck-origin.md)): `NUXT_PUBLIC_DECKS_URL`, with `NUXT_STUDIO_URL`. One server answers both hosts, and without both variables one origin serves everything.

`routeSide()` of `#shared/origins` sorts each route: a deck page, a route of the studio, or one that both origins answer. `test/unit/origins.test.ts` fails on a new route until it is sorted. `layers/studio/server/middleware/01.origins.ts` leads each page to its origin and refuses the requests of the studio on the deck origin.

On the deck origin, the session of the studio does not exist. A signed-in person reads a private deck there with a view pass: the studio puts a ticket of one minute in the redirect, and `/deck-pass` exchanges it for a cookie that names the last 30 decks opened. The pass ends with the session of the studio, two hours after the redirect at most, and the server reads the rights of the account again at each request. It also lets its holder comment ([0037](decisions/0037-comments-on-deck-pages.md)).

Three limits remain:

- The editor previews a deck on the origin of the studio, with the session of the person who edits.
- The decks share the cookies of their origin: a script of one deck can use the pass and the passwords that the browser holds for the others.
- A page of another site can lead a signed-in person to the login page of a deck, whose button names the page it opens.

## Spaces

A space holds its decks, folders, grants and members. Accounts and personal tokens belong to the instance, and a membership gives an account its role in a space ([0039](decisions/0039-an-instance-serves-several-spaces-from-one-database.md), [0041](decisions/0041-an-account-belongs-to-the-instance-and-joins-spaces.md)). `layers/studio/server/db/ownership.ts` lists the owner of each table.

PostgreSQL filters the rows of a space by row security ([0040](decisions/0040-the-database-filters-the-rows-of-a-space.md)). `Database.inSpace()` gives the stores of one space, and sets `vignettes.space` in the transaction of each call. Three rules follow:

- A migration that adds a table of a space enables and forces its row security, and creates its policy.
- A migration that reads or writes rows of a space sets `vignettes.space` first.
- What the server keeps outside the database, such as a room, a cookie or the key of an image, names the space.

A request gets its space from `layers/studio/server/middleware/00.space.ts`, and `useStores()` throws outside a space. Outside a request, `withSpace()` opens one, in the modules that `WITH_SPACE_HOME` of `eslint.config.js` lists. A middleware of an application that extends the layer runs before `00.space.ts`: it wraps its work in `withSpace((await spaceOfRequest(event)).id, work)`.

### Addresses

With `NUXT_SPACE_ADDRESSES=1`, the studio names the space in its path, `<studio>/<space>/…`, and each space has its own deck host, `<space>.<deck host>` ([0042](decisions/0042-the-decks-of-a-space-on-a-subdomain-of-the-deck-origin.md)). The setting needs the two origins. Without it, the addresses hold no space and the server refuses a database of several.

`layers/studio/shared/origins/space-address.ts` reads and writes these addresses. The server takes the name out of the path before it routes the request, so that routes and pages read one path in every space, and sets `app.baseURL` to `/<space>/`. `useSpaceAddress()` writes the addresses that leave the router. An earlier name of a space leads to its current one ([0043](decisions/0043-a-space-keeps-every-name-it-has-had.md)).

The first space keeps what an instance has once: the frozen bundles, the files of the content directory under `/images`, the content token and the acceptance kit. `inFirstSpace()` closes them to the others.

### Limits

A space has a limit of decks, trash included, and a limit of image weight, which `mise run space:limits` changes. The first space has none. A space at its limit refuses an addition and keeps the rest open. `layers/studio/server/db/postgres/quota.ts` counts both. `reserveDecks()` locks the row of the space before each insertion into `decks`: a transaction that already holds a row of `decks` never asks for that lock, which would deadlock. Removing an image from a deck frees no room, since its file stays.

## One process

An instance runs one server process ([0004](decisions/0004-one-process-per-instance.md)), which keeps in memory the open collaborative documents, the counters of the rate limits, the editors since the last snapshot, the redeemed deck tickets, and the queue and results of the deck readings. With a second process, two people could edit one deck in two documents that never merge.

## Extending the format

- A theme is a directory with a manifest and an SCSS entry: [theme-system.md](theme-system.md).
- A component is a Vue file and an entry that `registerDeckComponents()` declares.
- An extension declares, with `registerDeckExtension()`, its components, its media schemes, one key of the frontmatter and its checks: [the README of the core](../packages/core/README.md#extensions) describes them. `@vignettes/storybook` is an example.

An extension registers in a plugin of the application, in a Nitro plugin, in the reading thread and, for a check, in `registerKnownComponents()` of the command line.

## Interface

### Languages

The interface is in French and English, without a language in its addresses: the browser gives the first one, and a cookie keeps the choice. The messages are in `layers/studio/i18n/locales/`, one file per area, and those of the editor in `packages/editor/i18n/locales/`. A plain module receives `t` from the component that uses it, and a declarative table holds message keys. The server answers its errors in English. The controls of a deck follow the language of the deck, from `deckMessages` of the core.

### Interface themes

`NUXT_PUBLIC_UI_THEME` sets the colors, the radius and the typeface of the studio, apart from the themes of the decks. `UI_THEMES` of `layers/studio/src/utils/ui-themes.ts` lists them, and each has its stylesheet in `layers/studio/src/assets/css/themes/`. The documentation site imports these files by their path: whoever moves one updates `site/`.

### Features on trial

`TRIAL_FEATURES` of `layers/studio/shared/trials/index.ts` lists the features on trial, which open with the acceptance kit or on an instance that names them in `NUXT_TRIALS` ([0017](decisions/0017-features-on-trial-per-environment.md)). A component asks `useTrial()`. A feature leaves the list when it ships to everyone.

## Telemetry

An instance sends its audience to Umami and its errors to GlitchTip when its variables name them ([0013](decisions/0013-self-hosted-audience-and-error-tracking.md)). A page view sends the template of the route, and the path and the title for a public deck alone. Each error goes through `scrubErrorEvent()`, and each trace through `scrubTransactionEvent()`. A frozen bundle sends nothing.

The studio sends an event once an action succeeds ([0014](decisions/0014-studio-events-without-person-identifier.md)). `layers/studio/shared/telemetry/events.ts` declares each event, `packages/editor/src/events.ts` those of the editor and `site/app/utils/sandbox-events.ts` those of the sandbox. An event names an action on an object in the past tense, and `via` the part of the interface it starts from. To offer the same action elsewhere, add a value to `via`. A change of meaning declares another event.

## Sandbox

The sandbox of the site keeps a deck in the browser and sends neither its text nor its images. The text is in `localStorage`, written by `useSandboxDeck()`, and the images in IndexedDB, written by `useSandboxMedia()`. One tab writes, the one that holds the Web Lock `vignettes:sandbox`, and the others follow it read-only. The pages carry a policy that limits their scripts ([0038](decisions/0038-the-sandbox-pages-carry-a-script-policy.md)).
