# Vignettes Architecture

## System Overview
A Nuxt 4 application that turns MDC markdown into reveal.js slides. Ports and adapters: a framework-free deck core answers what a deck is, the render module draws it, and the studio adds the catalog, the access rules and the editor around it. Every page renders per request in production; the single-deck bundle is the only prerendered output.

## Core Stack
- Nuxt 4 (SSR, file-based routing) with Nitro's `node_server` preset
- @nuxtjs/mdc (markdown parsing, Vue component support)
- reveal.js (presentation framework, client-only)
- PostgreSQL through drizzle-orm, behind the storage ports: node-postgres for a server, PGlite in the process for development and the tests; the SQLite adapter (better-sqlite3) runs an instance that sets `NUXT_DATABASE_DRIVER=sqlite`. Each adapter has its migrations in `layers/studio/server/db/<adapter>/migrations`
- Yjs + Hocuspocus (collaborative draft), CodeMirror 6 (editor)
- nuxt-auth-utils (session, GitHub and Google OAuth)
- nuxt-og-image with Takumi (link preview images, drawn by the server on request, off in bundle mode), in the typefaces that @nuxt/fonts serves: Lexend Deca, and Marianne from the files of the dsfr deck theme. The image of the studio takes the typeface of the interface theme of the instance
- @nuxt/ui + Tailwind CSS (app shell), Pinia Colada (client queries); slides themed via SCSS
- zod (deck metadata + config validation), sass (theme compilation)
- pnpm (catalog in pnpm-workspace.yaml), Node 22, vitest

## Directory Structure
The repository holds three kinds of code. `packages/` holds the units that know nothing about this instance. Most are published: the deck core, the Nuxt render module, the three extension modules, the themes and the orthotypography. The editor of a deck and the archive of a deck are private packages of the repository, not published to npm. `layers/studio/` is the application a tenant extends: catalog, access, accounts, edit page, collaboration, trash, acceptance kit, with its own `src/`, `server/` and `shared/`. The repository root is one such tenant: it extends the layer, installs the modules, and adds its themes, its brand component and its deployment. An instance of a tenant serves the single space of its database ([0039](decisions/0039-an-instance-serves-several-spaces-from-one-database.md)): a space holds its decks, folders, grants and memberships, and an account belongs to the instance ([0041](decisions/0041-an-account-belongs-to-the-instance-and-joins-spaces.md)).

`site/` holds the site of the project, its home page, its documentation under `/docs` and its sandbox, where a person writes a deck without an account: a Docus application, generated as static files, that installs the render module and its three extension modules so its pages show live decks, and extends the layer of the editor for the sandbox.

The sandbox keeps its deck in the browser of the person, and sends neither its text nor its images. In `localStorage`, under keys that start with `vignettes:sandbox:`, `site/app/composables/useSandboxDeck.ts` alone writes the text, its revision number and the origin of an opened archive, `useSandboxPreference.ts` writes the preferences of the editor, and `useSandboxMedia.ts` notes that it asked the browser to keep the data; Nuxt UI keeps the width of the panels under a key of its own. `useSandboxMedia.ts` alone reads and writes the images in IndexedDB, through `site/app/utils/sandbox-media-store.ts`, and reads the stored text to know the images it cites. One tab writes: the one that holds the Web Lock `vignettes:sandbox`. The other tabs open the deck read-only and follow its writes, until they take the lock. In a browser without Web Locks, each tab writes. The pages of the sandbox carry a content security policy that limits their scripts ([0038](decisions/0038-the-sandbox-pages-carry-a-script-policy.md)).

Inside `layers/studio`, files import each other by relative path, since `~` resolves to the application's source directory and never to a layer's. The layer redeclares `#shared` so it keeps pointing at the domain it carries.

```
packages/
  core/          the dialect: schema, model, deck resolution, transforms, theme tokens, component contract
  nuxt/          the render module: Reveal layer, generic components, parsers, theme pipeline
  charts/        the charts extension: charts drawn with Observable Plot, the check of their description and data
  schemas/       pictogram steps, drawn diagrams, guided file reading
  storybook/     the Storybook extension: story embeds, their scaling, the check of the stories
  typographie/   the French orthotypography directive
  freeze/        the static bundle of one deck, and the build toggles it reads
  pptx/          the PowerPoint file of a deck, with editable text
  archive/       the zip archive of a deck and its images, read and written through fflate
  editor/        the editor of a deck, a Nuxt layer that the studio and the site extend: CodeMirror source, panels, problems, preview
  cli/           the command line `vignettes`, built into one file with the packages it reads
  vignettes/     the package that `npx vignettes` runs: it depends on @vignettes/cli
  theme-kit/     engine CSS: semantic tokens, Reveal patches, layouts, scale presets
  theme-dsfr/    the brand-neutral DSFR base

layers/studio/
  src/           pages, catalog components, the edit page that hosts the editor, queries, session
  server/        API routes, storage ports and their PostgreSQL and SQLite adapters, auth, collab, asset routes
  shared/        the domain reached through #shared: access, projects, catalog contract, trash, storage

themes/          this instance's themes, compiled to public/themes/
presentations/   this instance's content directory, ignored by git: deck stubs, registry.yml, projects.yml
site/            the home page, the documentation and the sandbox of the project, a Docus application
scripts/         content and build commands, run through mise
test/            unit and golden suites
```

## Domain layer (`#shared`, inside the studio layer)
Ports and adapters: `layers/studio/shared/` holds framework-free, I/O-free domain logic that
both the client and the Nitro server import through `#shared/...`; the adapters that touch
session, crypto, filesystem or YAML sit in `layers/studio/server/utils/`. A `shared/<x>`
module usually has a matching `server/utils/<x>` adapter, as `shared/access` has
`server/utils/access.ts`.

`eslint.config.js` checks these boundaries: `@vignettes/core` imports zod, js-yaml, yaml, flat, slugify and its own files; the extension modules `@vignettes/charts`, `@vignettes/schemas` and `@vignettes/storybook` import `@vignettes/core` and `@vignettes/nuxt`, and no other package of the repository, and `@vignettes/nuxt` imports none of them; the editor (`packages/editor`) reaches no route of its host: it imports nothing of `layers/`, no `#`, `~` or `@` alias of the host, no request or Yjs library, and calls no request, cookie or runtime configuration function, so its host page passes what it reads from a server as a prop of `DeckEditor` ([0035](decisions/0035-the-editor-reaches-no-route-of-its-host.md)); `packages/editor/src/events.ts`, the events of the editor, imports `@vignettes/core` and zod, and `shared/` reads it through `@vignettes/editor/events` and nothing else of the editor; `@vignettes/pptx` imports `@vignettes/core`, pptxgenjs, jszip and pptx-embed-fonts and uses no browser global (`fetch`, `XMLHttpRequest`, `document`, `window`, `Image`, `navigator`), so the render module gives it the images and the font; `@vignettes/archive` imports `@vignettes/core` and fflate, uses no `node:` module and no browser global, and is the one module that imports fflate ([0034](decisions/0034-carry-a-deck-and-its-images-in-one-archive.md)); jszip is imported by `@vignettes/pptx` and three tests of the PowerPoint export; the files of `@vignettes/storybook` that the command line imports (`extension.ts`, `story-url.ts`, `story-check.ts`, `components.ts`, `component-attributes.ts`) import `@vignettes/core` and one another; `@vignettes/cli` imports `@vignettes/core`, `@vignettes/archive`, the component data of `@vignettes/schemas`, the extensions of `@vignettes/storybook` and `@vignettes/charts` (`@vignettes/storybook/extension`, `@vignettes/charts/extension`), zod and the `node:` modules, reads nothing of `layers/`, and gives each resource one module of `packages/cli/src`: `cli.ts` reads `process.env`, `output.ts` writes the standard output and sets the exit code, `prompt.ts` asks the questions through `@clack/prompts`, `storage.ts` loads `@napi-rs/keyring` by `import()`, `files.ts` reads the deck files, the archives and their images, writes the pulled files, and reads and writes the state file, and `remote.ts` calls `fetch`, for the instances and the addresses the checks of the extensions name; `shared/` imports no framework, no I/O module and no render module, reads no `process.env`, and keeps `yjs` to `shared/collab`; `server/` reads `process.env` through `server/utils/config.ts` alone, and the host a request reaches through `server/utils/deck-origin.ts` alone; drizzle-orm and the database drivers (better-sqlite3, pg, PGlite) are imported by the adapters (`server/db/sqlite/`, `server/db/postgres/`), the test helpers and `test/unit/migrations.test.ts`; `@nuxtjs/mdc` is imported by the render module, the configuration files and the tests. The `exports` of `@vignettes/nuxt` list its public entry points, and its slide helpers stay out of the auto-imports, so a helper reached without an `import` cannot escape these rules. The rules read `import`, `export … from` and `import()` of a literal, and compare the file a relative path reaches with the paths of the boundary.

The deck core is the workspace package `@vignettes/core`, which depends on nothing in the
application and ships its TypeScript sources (`build.transpile` for Vite,
`nitro.externals.inline` for the server bundle).

- **`@vignettes/core/deck`**: "what is the config of this deck?". `resolveDeck()` is the pure pivot the three deck routes converge on: it merges layers (preset → stub → note-frontmatter whitelist), validates once through the zod schema of `deckMetaSchema()`, which holds the keys of the core and those of the registered extensions, and returns metadata + body + provenance. Also exposes the **parser port**: `ParserId = 'heading' | 'separator'`, `parserIdFor(meta)`, and the `DeckParser` contract. The concrete parsers depend on the MDC runtime, so they live in the render module (`PARSERS` registry); `usePresentation` selects one via `PARSERS[parserIdFor(metadata)]`.
- **`@vignettes/core/render`**: the writer side, with the Reveal config defaults, iframe sandbox policy, asset-URL rebasing, the address of a media reference through the scheme that resolves it, named transforms, print writer.
- **`@vignettes/core/theme`**: theme **tokens** are the single source of truth for a theme's data (backgrounds, Reveal dimensions), from which presets, backgrounds, and the generated SCSS partial derive; `consistency` cross-checks tokens ↔ compiled CSS ↔ source at boot.
- **`@vignettes/core/status`**: the publication status and lifecycle vocabulary, re-exported by `shared/access`.
- **`shared/access`**: "may this actor view/list/admin this deck?". Pure `Role`, `PublicationStatus`, `decideAccess`/`canList` capability matrix, env login→role resolution.
- **`shared/collab`**: markdown ↔ Y.Doc conversion for the collaborative draft.
- **`shared/presentations`**: catalog wire contract + status display config, shared by `GET /api/presentations` and the home/admin pages; the history contract and its order (`history.ts`); the family rules (`family.ts`: a replacement never loops, a family stays inside one folder).
- **`shared/projects`**: project-registry schema (YAML I/O in `server/utils/projects.ts`); the folder paths (`folders.ts`): folders have two levels, and a path names a top-level folder, `folder`, or a subfolder, `folder/subfolder`.

## Data Flow
```
[published version in the database] → [studio server adapters] → [resolveDeck (@vignettes/core/deck)] → [API route JSON]
                                                                                         ↓
[API route] → [usePresentation] → [readPresentation, in the reading thread of the server] → [PARSERS[parserIdFor(metadata)].parse()] → [Slide[]]
                    ↓                         (parser port of @vignettes/core/deck, implemented in @vignettes/nuxt)
             [useAsyncData caching]
                    ↓
        [RevealPresentation + MDCRenderer]
                    ↓
         [useReveal + useTheme]
                    ↓
             [Rendered slides]
```

## Key Patterns

### Rendering Strategy (SSR)
Production runs SSR via the Nitro `node_server` preset (see Deployment). Every page and API route renders per request: the catalog and the decks depend on the session and on the database, neither of which exists at build time, so `nuxt.config.ts` sets no prerender rule outside bundle mode.
- Data fetching goes through Pinia Colada queries over a typed client; SSR requests forward the session cookie with `useRequestFetch`.
- Reveal.js is imported client-side only.
- Bundle mode (`BUNDLE_ONLY_SLUG`) prerenders one deck and its API JSON into a self-contained, JS-free static bundle (`noScripts`, inlined CSS); a Nitro plugin turns the page into a standalone Reveal document.

### Telemetry
An instance sends its page views to Umami and its errors to GlitchTip when its variables name them ([README](../README.md)). `layers/studio/src/utils/page-view.ts` writes each page view and posts it to the sending API of Umami, and `PAGE_VIEW_PAGES` classifies every page: a page of the studio sends its route template, and `StudioDeck` sends the path and the title of a public deck. `layers/studio/sentry.client.config.ts` and `layers/studio/sentry.server.config.ts` are the two readers of the SDK, and each event goes through `scrubErrorEvent` of `layers/studio/shared/error-tracking.ts`. The server also sends the traces of a share of its API requests, which `tracesSampler` picks by their path and `scrubTransactionEvent` reduces to the route template, the status code and the durations of the spans, and `sentry.client.config.ts` drops the transactions of the browser. `measureActorRead` of `layers/studio/server/utils/actor-read.ts` adds the span `actor.read` around each read of the role. The `connect-src` of a page holds the origins of these services (`telemetryOrigins` of `serverConfig()`), and its `script-src` does not. A frozen bundle sends nothing.

The studio also sends an event after an action succeeds, and for the PDF export when the reader opens the print view. `layers/studio/shared/telemetry/events.ts` declares each event and the values of its data, and a component sends one through `track()` of `useStudioEvent`, under the route template of the page. The editor declares its own events in `packages/editor/src/events.ts` and hands them to the `track` prop of `DeckEditor`; the studio adds their schemas to its catalog, and the edit page sends them through `useStudioEvent`. The sandbox of the documentation site sends the events of the editor and its own gestures, which `site/app/utils/sandbox-events.ts` declares, through `track()` of `site/app/composables/useSandboxEvent.ts`, under the address of its page without the query and the fragment. An event names an action on an object in the past tense, and `via` names the part of the interface it starts from. To offer the same action from another place, add a value to `via`. Keep the name of an event and the meaning of its data: for a change that alters them, declare another event.

### Deck origin
The reasons for a separate origin are in [0003](decisions/0003-separate-deck-origin.md). An instance may serve its deck pages from an origin of their own, on another registrable domain than the studio (`NUXT_PUBLIC_DECKS_URL`, with `NUXT_STUDIO_URL`). One server answers both hosts:
- `routeSide` of `#shared/origins` sorts each route: a deck page (`/slides/`, `/p/`, `/unlock/`, `/frozen/`), a route both origins answer (the deck reads, the two unlock routes, the comment routes, the files and the module routes a deck page loads), or a route of the studio. `test/unit/origins.test.ts` lists every route Nitro serves and fails on a new one until it is sorted.
- `server/middleware/01.origins.ts` sends a deck page of the studio to the deck origin, and a page of the studio requested on the deck origin to the studio; it refuses the other requests of the studio on the deck origin. `src/middleware/origins.global.ts` turns a link between the two kinds of page into a full navigation, which the server redirects.
- `server/utils/deck-origin.ts` is the one reader of the host a request reaches. On the deck origin, `getActor` answers anonymous.
- A signed-in person reads a private deck or a draft there with a view pass (`server/utils/deck-pass.ts`), one cookie that names the last 30 decks the person opened. The studio seals a ticket of one minute into the redirect when the person opened the deck with a click in the studio or from the address bar (`Sec-Fetch-Site` `same-origin` or `none`), and `/deck-pass` turns it into the pass cookie. The pass ends with the session that asked for the ticket, at most two hours after the redirect. `getDeckActor` reads the account of the pass again at each request, so that a logout or a lost grant ends it; the pass also authenticates comment reads and writes on the deck ([0037](decisions/0037-comments-on-deck-pages.md)), while the other write routes read the studio session alone. Neither personal tokens nor the content token are accepted on the deck origin. A person sent from the deck origin to the login page opens the deck with its button.
- Without `NUXT_PUBLIC_DECKS_URL` and `NUXT_STUDIO_URL` both set, and in bundle mode, one origin serves everything. The server writes the side of each request in `event.context.originSide`, which the pages read through `useOriginSide`.

The deck origin has three limits:
- The editor previews a deck in its own page, on the origin of the studio, with the session of the person who edits.
- The pages of the deck origin share its cookies: a script of one deck can use the view pass and the unlock cookies of the other decks the same browser opened. The server keeps the pass to the decks it names; the browser does not.
- A page of another site can open `/login?redirect=<deck page>` and wait for the signed-in person to click « Ouvrir la présentation »; the text above the button names the page of the deck.

### Slide Parsing Rules
The decisions on the format are [0001](decisions/0001-deck-format-in-the-core.md), [0005](decisions/0005-earlier-forms-stay-readable.md) and [0006](decisions/0006-adapter-keys-under-their-adapter.md). `splitSlides` of `@vignettes/core/deck` holds the slide boundaries the two parsers, the editor and the catalog share; fenced code and MDC block components are read as content, never as boundaries.

1. **H1**: Title slide (single, keeps content together until first H2)
2. **H2**: Horizontal slide separator
3. **H3**: Vertical slide separator (nested under H2)
4. **HR** (`---`): Alternative horizontal separator
5. Each slide tagged with the class of its role, which `surfaceLevel` gives (`slide-h1` title, `slide-h2` section, `slide-h3` content)
6. **`:slide-background{image="..."}`**: Inline override for per-slide background image; extracted and removed from rendered output by the parser.
7. **Full-slide components** (`fullSlide` in the component contract, `fullSlideComponentNames()`): on a slide without a media, skip the header/body split and render all children in `body`. The slide gets `fullSlide` and the CSS class `layout-full`.
8. **`:layout{media="..." ...}`**: Slide-level layout annotation, read by `readLayout` of `@vignettes/core/deck` into `Slide.layout`: a media beside, above, below or behind the text (`media`, `size`, `fit`, `position`…) and the heading mode (`heading`). `LAYOUT_ATTRIBUTES` lists the attributes for the parser, the editor and the deck plugin; the geometry is in `@vignettes/theme-kit`. The names of the earlier format are translated on reading.

### Storage
The reasons for the ports and for PostgreSQL are in [0002](decisions/0002-storage-behind-ports.md). `layers/studio/server/db/ports.ts` declares one interface per store, and `InstanceStores` and `SpaceStores`, the sets an adapter provides; it reuses the ports of `@vignettes/core/deck` and `#shared` and imports no driver. Every method returns a promise, and an operation that must be atomic is one method, which the adapter runs in one transaction. Two adapters implement the ports. `server/db/postgres/` holds a `pgTable` schema, its drizzle migrations and the stores, written once against drizzle's `PgDatabase` and assembled by `connection.inSpace(spaceId)` and `postgresInstanceStores(db)`; node-postgres and PGlite both run them. On node-postgres, `begin` and the setting of the space go to the server in one query. `server/db/sqlite/` holds the SQLite schema, its migrations, `sqliteStoresInSpace(db, spaceId)` and `createSqliteInstanceStores(db)`. The two schemas give their tables and columns the same names, so `copySqliteToPostgres()` copies a SQLite database row by row. The rules every adapter applies are in `server/db/`: snapshot retention, the data migrations and the heading-parser rewrite, the free project slug, the identity of an invited account and the spellings of a handle, and how a stored value reads back (an invalid status, grant, role or token scope fails closed).

`readDatabaseConfig()` of `server/db/config.ts` chooses the database from the environment: the PostgreSQL server of `NUXT_DATABASE_URL`, through a pool of five connections whose TLS follows the URL's `sslmode`; otherwise PGlite in `.data/pglite` (`NUXT_PGLITE_DIR`); the SQLite file of `NUXT_DB_PATH` when `NUXT_DATABASE_DRIVER=sqlite`. `server/db/open.ts` opens it with its stores: `openDatabase()` for the server, `openDatabaseFile()` for a script. PGlite accepts one process per directory, so a lock file next to the directory names its holder: a script refuses to start while the development server holds it, and a new worker of the development server waits for the one it replaces.

At boot, a Nitro plugin starts `databaseReady()` of `server/utils/db.ts`, which applies the schema migrations, then the data migrations. Nitro calls a plugin without awaiting it but awaits its `request` hook, so every request waits there until the migrations end, and a migration that fails stops the process. A websocket upgrade and the other boot plugins skip that hook and await `databaseReady()` themselves; `useStores()` throws before it resolves. The accessors of `server/utils/sources.ts`, `collab.ts` and `users.ts` read one store each. The local content scripts open the database through `openDatabaseFile()` and write through the `archive` port. `content-push`, `content-pull` and `theme-rename` reach a deployed instance through the `/api/content/*` routes with its content token, so the instance runs them on whatever database it uses. These modules and the adapters import each other by relative path with the `.ts` extension, so Node runs them without Nuxt.

The store tests are contracts: each suite runs over `ADAPTERS` of `test/unit/helpers/adapters.ts`, SQLite and PGlite in memory, opened once per file and emptied before every test, and checks rows through the table helper of that file. PGlite runs the stores under the role `vignettes_app`, which is neither a superuser nor `BYPASSRLS`; `test/unit/stores-in-spaces.test.ts` writes through the stores of a second space and checks that the stores of the first space do not read those rows. A PGlite instance takes close to 1 GB, so Vitest runs four workers at most. The migration tests run on both adapters.

### Spaces
`server/db/ownership.ts` lists every table with its owner. `spaces`, `space_names`, `users` and `personal_tokens` belong to the instance; each other table belongs to a space, and its rows carry the space in `space_id`. A membership (`space_members`) gives an account its role in one space, `owner`, `editor` or `viewer`, and `server/utils/actor.ts` reads the role of the current space from it. A key that names a deck, a folder, an alias, an image, a grant or a data migration holds the space, and so does a foreign key between two tables of a space.

The stores of a space reach their rows through `Database.inSpace(spaceId)` of `server/db/open.ts`, the stores of the instance (accounts, tokens, spaces) through `Database.instance`. On PostgreSQL, `inSpace` runs each call of a store in its own transaction, and `enterSpace` sets there `vignettes.space`, which the row security policies and the defaults of `space_id` read ([0040](decisions/0040-the-database-filters-the-rows-of-a-space.md)). The migrations write the policies, which `schema.ts` leaves out: a migration that adds a table of a space enables and forces its row security and creates its policy, as `0006_space_isolation.sql` does, and a migration that reads or writes rows of a space sets `vignettes.space` first, since the policies hold the owner of the tables too. A SQLite database holds a single space, and a trigger refuses a second row in `spaces`; `sqliteStoresInSpace` adds no transaction around a call. A store of a space reads `users` only through a join from a row of its space and never writes to `users` or `personal_tokens`, which `test/unit/space-stores.test.ts` checks. `SpaceStore.create` and `rename` write the names: `spaces.slug` holds the current one and `space_names` every name a space has had, so that no other space takes one. `isSpaceName` of `shared/origins/space-address.ts` gives the rule of a name and the reserved ones; `mise run space:create` and `mise run space:rename` add and rename a space. `AccountStore.spaces` reads the memberships of one account in every space: on PostgreSQL, `asAccount` sets `vignettes.account` in a transaction that sets no space, and the policy `own_memberships` opens these rows to reading alone. The content scripts work in the first space (`firstSpace` of `server/db/open.ts`). The data migrations run once in each space, and `data_migrations` records them per space. What the server keeps outside the database names the space too: the collaborative rooms and the editors since the last snapshot (`roomName` of `shared/collab/room.ts`), the deck tickets, the view pass and the unlock cookie, the limit of the password attempts, the files of the uploaded images (`mediaObjectKey`) and the lines of the logs. The first space (`FIRST_SPACE` of `shared/spaces`) keeps the names it had for its rooms, its images and its logs. What the instance has once belongs to the first space, and `inFirstSpace` of `server/utils/space.ts` closes it to the others: the frozen bundles and their `frozen/` keys, the files of the content directory under `/images`, the content token, the acceptance kit and the reload of the published themes. At boot, the schema migrations refuse a connection role that is a superuser or `BYPASSRLS` (`current_user`), for the server and for the scripts; `databaseReady()` then refuses a table of a space without forced row security, and without `NUXT_SPACE_ADDRESSES`, a database that does not hold exactly one space.

`server/utils/space.ts` is the one module of the current space: `useStores()` of `server/utils/db.ts` reads it and throws outside a space. A request gets its space from `server/middleware/00.space.ts`, which Nitro runs before the other middlewares of the layer, since it orders them by file name; `useEvent()` hands the request to `space.ts` (`nitro.experimental.asyncContext`). Outside a request, the boot plugins and the hooks of the collab server run their work in `withSpace(spaceId, work)`, with the space of the collab connection context; the lint allows `withSpace` in the modules that `WITH_SPACE_HOME` of `eslint.config.js` lists. The modules of `server/db/` and the scripts run under Node without Nitro, and open a space through `Database.inSpace`. The lint rules of the current space cover `layers/studio/server/`. Nitro runs the middlewares of the tenant before those of the layer, so a middleware of a tenant that reads the stores runs before `00.space.ts`, and `useStores()` throws there: the middleware runs its work in `withSpace((await spaceOfRequest(event)).id, work)`. A plugin of a tenant that reads the database at boot awaits `databaseReady()`, then runs its work in `withSpace(servedSpace(), work)`.

`NUXT_SPACE_ADDRESSES=1` names the space in each address, and lets one server serve several spaces: `<studio>/<space>/…` on the studio, `<space>.<deck host>/…` for its decks. The setting needs the two origins, and a name that an address can hold for each space: the server refuses to start otherwise. `shared/origins/space-address.ts` reads and writes these addresses. `server/plugins/space-path.ts` takes the first segment out of the path before h3 routes the request, so the routes, the pages and `shared/origins/routes.ts` read one path in every space; `spaceOfRequest` of `server/utils/space.ts` turns the name, current or earlier, into a space, and answers 404 for a name that no space has had. An address without a name reaches the first space. `00.space.ts` then sets, in the copy of the runtime config that Nitro keeps for one request, `app.baseURL` to `/<space>/`, which the router, the links and the requests of the page follow, and `public.decksUrl` to the deck origin of the space. `useSpaceAddress` of the pages writes the addresses the router does not: the links that leave it, the page a login returns to, the socket of a shared draft, and the images of a deck in the studio, whose text keeps `/media/<name>`. A collab socket opens past the plugins and the middlewares, and names its space in its query (`/collab?deck=<slug>&space=<name>`). `server/middleware/01.origins.ts` then sends each page to the address of its space: a page asked without a name goes to the first space, a page asked under an earlier name to the current one, a page of the instance asked under a space to its address without one, and a deck page to the subdomain of its space; a read of a route of the studio on a deck origin goes to the studio under the name of its space, unless it belongs to the instance, and a write answers 404. `routeOwner` and `pageOwner` of `shared/origins/routes.ts` say which routes and pages belong to the instance. Every other route answers where it is asked, so that the command line and a tab opened before a change keep working; a health check on the loopback address reads its page. Each redirect is temporary (302). With the setting, a login creates an account without a space (`joinAtLogin` of `server/utils/users.ts`): `NUXT_OWNER_LOGINS`, `NUXT_EDITOR_LOGINS` and the first account of a new instance give a role in the first space, and the owner of a space adds a member by invitation or by sharing a deck. A refusal answers such an account 404 where a visitor reads 401, since it may hold a role in another space. The owner of a space takes a member out of it, and `scripts/account-remove.ts` deletes an account. Without the setting, the addresses hold no space, and the server refuses a database of several spaces.

To serve two spaces on a build of `mise run build`, as `playwright.config.ts` does for `test/e2e/spaces.e2e.ts`, migrate the database, sign in once to the studio or start it with `NUXT_OWNER_LOGINS` so that the first space has an owner, give the first space a name and add a second one, then start the server with the two hosts:

```bash
export NUXT_SPACE_ADDRESSES=1 NUXT_STUDIO_URL=http://studio.localhost:3000 NUXT_PUBLIC_DECKS_URL=http://slides.localhost:3000
mise run db:migrate
mise run space:rename default atelier
mise run space:create equipe --title=Équipe --owner=github:<login>
node .output/server/index.mjs
```

### Deck history
A deck keeps every publication as an immutable `deck_versions` row, and its draft as `deck_draft_snapshots` rows taken while people edit (at most one every five minutes, plus one when the last editor leaves), on each solo save, before a restore, and on demand with a label. `snapshotsToDrop` in `server/db/snapshot-retention.ts` prunes them: the last day whole, then one per hour for a month, then one per day, labelled ones kept, with a cap on each group. Restoring copies a version or a snapshot into the draft through the open collab room when there is one, and keeps the replaced draft as a snapshot, so the history only grows. The logins of the editors between two snapshots are gathered in process memory by the collab hooks: a restart forgets the interval, and the deployment runs one instance. Times are stored to the second; `compareHistoryEntries` orders equal seconds.

### Families
Decks that are variants of one presentation share a free-text `family` on their rows, with no row of its own, and a `variantLabel`; a deck replaced by a newer edition points at it through `supersededBy`. The folder page draws a family as one card, the viewer offers the variants the visitor may open, and `POST /api/presentations/:slug/duplicate` creates a variant or a replacing edition from a deck.

### Interface languages
The studio is translated with `@nuxtjs/i18n`, configured in `layers/studio/nuxt.config.ts`: French by default, English, no locale in the URLs. The first visit follows the language of the browser, the selector in the header changes it, and the cookie `vignettes_locale` keeps the choice. The messages are JSON files in `layers/studio/i18n/locales/<locale>/`, one per area of the interface (`common`, `catalog`, `deck`, `editor`, `admin`, `account`, `auth`, `recette`, `privacy`). The editor carries its messages in `packages/editor/i18n/locales/<locale>/` (`editor`, `reference`), which `@nuxtjs/i18n` merges with those of its host; a key is defined in one of the two places. The editor also exports `labelRevealArrows` (`@vignettes/editor/reveal-arrows`), which names the arrows of a Reveal deck with its keys `editor.preview.arrows.*`, to the viewer of the studio and to the full-page deck of the sandbox. `test/unit/i18n-locales.test.ts` fails when two locales do not carry the same keys, when a key is defined twice, or when the editor writes a key its messages lack. A component calls `useI18n()`; a plain module that produces interface text (CodeMirror extensions, the authoring reference) receives `t` from the component that uses it, and a declarative table holds message keys (`labelKey`). The server answers errors in English.

The chrome of a deck (controls, loading veil, print overlay, enlarge hints) follows the `lang` of the deck instead: `deckMessages` in `packages/core/src/render/deck-messages.ts` carries its texts, so the render packages do not depend on the i18n module and a frozen bundle has them.

### Theme System
Three layers:
- `packages/theme-kit` (`@vignettes/theme-kit`): engine-level CSS shipped with every theme (Reveal patches, MDC `display: contents` bridge, media-layout grid, slide-h1/h2/h3 flex skeleton, quicklinks, neutral semantic tokens, the `layout` scale preset).
- `packages/theme-dsfr` (`@vignettes/theme-dsfr`): the brand-neutral DSFR base (palette, Marianne, light surfaces), usable as is and made to be extended.
- `themes/<name>/` in the application and in the content directory (`NUXT_CONTENT_DIR/themes`): a `theme.json` manifest (Reveal defaults, backgrounds, aliases), an SCSS entry that `@use`s the packages through sass's `pkg:` importer, and `assets/`.
- `pnpm build:themes` generates the token module from the manifests, compiles each theme to `public/themes/<name>.css` and copies its assets.
- Per-presentation selection via frontmatter (`theme: <name>`), aliases resolved by `resolveThemeName`; the CSS is loaded via `<link>`.
- In development the render module watches the theme directories and reloads the page.

`docs/theme-system.md` holds the full reference.

### Interface themes
The interface themes set the colors, the radius and the typeface of the studio, apart from the deck themes: `vignettes`, the default, with Lexend Deca on the palettes of Nuxt UI, `dsfr` and `lasuite`. Each has its CSS file in `layers/studio/src/assets/css/themes/`: `vignettes.css` sets the values under `:root`, and the others replace the palettes, the radius and the typeface under `:root[data-ui-theme='<id>']`. `UI_THEMES` of `layers/studio/src/utils/ui-themes.ts` lists the themes, and `resolveUiTheme` gives the theme of a page. `NUXT_PUBLIC_UI_THEME` sets the theme of the instance. Where the `ui-themes` trial opens, the account menu offers the other themes, and the cookie `ui_theme` keeps the choice of the visitor so that the server renders the page with it.

The site reads the same files by relative path: `site/nuxt.config.ts` and `site/app/app.css` import the three CSS files, and its composable `useUiTheme`, its header menu and its plugin `ui-theme.ts` import `ui-themes.ts`. The build of the site made from `staging` opens the menu with `NUXT_PUBLIC_UI_TRIALS`; since the pages are static files, a script in the head reads the cookie and sets the theme before the first paint. Whoever moves or renames one of these files in `layers/studio/src/` updates the imports of the site.

### Features on trial
`TRIAL_FEATURES` of `layers/studio/shared/trials/index.ts` lists the features on trial. `layers/studio/server/plugins/trials.ts` opens them where the acceptance kit opens, in development and on staging, and on an instance that names them in `NUXT_TRIALS` ([0017](decisions/0017-features-on-trial-per-environment.md)), and `useTrial(feature)` tells the studio whether a feature opens. A feature leaves the list when it ships to everyone.

## Build

1. `pnpm build` runs `build:themes` first (`build-theme-tokens.ts` then `build-themes.ts`), then `nuxt build`.
2. A Nitro plugin applies pending migrations at boot: the repo folders in development, the copies shipped with the output (`.output/server/migrations/<adapter>`) in production.
3. Output lands in `.output/` (server + public); the Docker runtime stage ships that folder only.

In bundle mode (`BUNDLE_ONLY_SLUG`), `nuxt generate` prerenders the one deck and skips the SPA fallbacks (`prerender:generate` hook).

### Client Hydration
- Initial load: SSR HTML
- Hydration: Vue takes over (except JS-free frozen bundles)
- Navigation: client-side routing
- Data: JSON from the API routes, cached by Pinia Colada

## Extending

A **theme** is a directory with a manifest and an SCSS entry, in the application or in the content directory; `docs/theme-system.md` holds the recipe.

A **component** is a Vue file plus an entry declared with `registerDeckComponents`, which a Nuxt module or the application does in a plugin. `@vignettes/charts`, `@vignettes/schemas` and `@vignettes/storybook` are three such modules.

An **extension** is what a package declares with `registerDeckExtension` of `@vignettes/core/deck`: its components and their group in the menus of the editor, its media schemes (a `src` of `:layout` written `<scheme>:<id>`, resolved to the address of a frame), one key of the frontmatter under its name, its checks, which `vignettes check` and `vignettes push` run on the addresses the command line reads ([0026](decisions/0026-extensions-add-media-schemes-a-key-and-checks.md)), and its block checks, which `checkDeck` runs on the content of its components ([0028](decisions/0028-extensions-check-the-content-of-their-blocks.md)). `@vignettes/storybook` registers `STORYBOOK_EXTENSION` in its Nuxt plugin and its Nitro plugin, the command line in `registerKnownComponents`.

A **parser** implements the `DeckParser` port of `@vignettes/core/deck` and joins the `PARSERS` registry of the render module.

## Deployment
Production is SSR, not static hosting:
- Nitro `node-server` preset (`NITRO_PRESET=node_server`), built into a multi-stage
  `Dockerfile` (deps → build → `node:22-slim` runtime with `.output/` only). In CI the image takes the `.output/` of the checks, passed as the named build context `output`: on `main` the end-to-end tests ran on it, on `staging` the checks build it without testing it.
- Content lives in the database; the image holds code only, so a content change never rebuilds it. With `NUXT_DATABASE_URL`, `run-app.sh` starts the app on that PostgreSQL server. Without it, `run-app.sh` sets `NUXT_DATABASE_DRIVER=sqlite`, restores the SQLite file from object storage on an empty volume and runs the app under Litestream replication.
- `.github/workflows/docker-publish.yml` builds + pushes the image to GHCR and deploys it over SSH: push to `staging` deploys the staging instance, push to `main` the production one (infra lives in a separate `vps-infra` repo).
- Runtime secrets are pulled from a self-hosted Infisical instance by `docker-entrypoint.sh` (`infisical run`); secrets never touch disk.
- On an instance that sets `NUXT_APP_CDN_URL`, the pages load their app files, those of `_nuxt/`, `_fonts/` and `themes/dsfr/fonts/`, from a static bucket ([0024](decisions/0024-app-files-from-a-static-bucket.md)): `scripts/static-push.ts` writes them there after the build and fails when a stylesheet of the build names another file of the public folder, `scripts/static-check.ts` checks before the server starts that the bucket holds the build, and `pagePolicy` names the bucket in the policy of the page. A frozen bundle is built without that address.
- Single-deck frozen bundles (`mise run freeze -- --pull <slug>`) are the static mode, served by `/frozen/**` behind the deck's access gate. The route adds to the page of a public bundle the preview image of its title slide (`server/utils/frozen-preview.ts`), which the bundle is built without. When the private bucket holds a publication mark for a bundle, the route rewrites the addresses of the files its page loads to the static bucket (`server/utils/frozen-page.ts`), where `scripts/upload-frozen.js` published them under a secret path ([0025](decisions/0025-published-bundle-files-under-a-secret-path.md)). `server/utils/frozen-bundle.ts` is the one module that reads the `frozen/` keys of the private bucket and the local `.frozen/` directory: the route reads a file through `readBundleFile`, and the freeze reads the page, the source text and the publication mark of a bundle through `readBundleState`. `server/utils/deck-lifecycle.ts` freezes and unfreezes a deck for `POST /api/presentations/:slug/freeze` and `unfreeze`: it checks the bundle against the published version with the rules of `shared/presentations/lifecycle.ts`, writes the `lifecycle` and the `frozenBundle` of the deck, and logs the change ([0027](decisions/0027-freezing-a-deck-in-two-gestures.md)). The name check of the freeze reads the database of one instance, and the instances that share a bucket share its `frozen/` keys ([0009](decisions/0009-one-instance-per-organisation.md)): a bundle built under one name for the production and for the staging instance is one set of files, the last one written.

### One instance at a time

The application runs as a single process, with one thread that reads the decks ([0036](decisions/0036-the-server-reads-the-decks-in-a-thread.md)). Five pieces of state are kept in the memory of that process: the rate limiter of the password attempts, of the personal tokens (failures, creations, requests) and of the slow readings of an account (`server/utils/rate-limit.ts`), the editors of a deck since its last snapshot (`noteContributor` in `server/utils/collab.ts`), the open collaborative documents of the Hocuspocus server (`useCollabServer`, same file), the deck tickets already redeemed (`server/utils/deck-pass.ts`), and the queue of the readings with the slides of the published decks (`server/utils/reading-queue.ts`) and their outlines (`server/utils/deck-outlines.ts`), which each process reads again. On an instance running SQLite, the file on a volume, replicated by Litestream, also accepts one writer.

With a second replica, each replica would count the password attempts and the token requests separately, a snapshot would credit only the editors who reached the replica that writes it, and two editors on different replicas would edit the same deck in two documents that never merge. A ticket could be redeemed once on each replica. The decision to run one process, and what running several would require, is [0004](decisions/0004-one-process-per-instance.md).
