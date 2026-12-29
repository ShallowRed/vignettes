# Development

[mise](https://mise.jdx.dev) installs the tools of `mise.toml` and runs the tasks, which `mise tasks` lists with their description. The repository needs Node 22, the line that `better-sqlite3` is built for, and the pnpm version of `packageManager`.

## Setup

`mise run setup` writes `.env` with a generated session secret, installs the dependencies, creates the database and installs a `pre-push` hook that runs `mise run check`. Then start the studio one of two ways:

- `mise run dev:nuxt` serves it at http://localhost:3000.
- `mise run dev` serves it over https behind [portless](https://github.com/vercel-labs/portless), at https://vignettes-studio.localhost, or under the name of the branch in a worktree. It prints the addresses to open, signed in as an owner. `PORTLESS_TAILSCALE=1` adds an address for the other machines of the tailnet.

`/auth/dev-login?role=owner` signs in without OAuth in development, with the role it names. Without mise, copy `.env.example` to `.env`, set `NUXT_SESSION_PASSWORD`, and run `pnpm install` and `pnpm dev`.

The catalog of a new checkout is empty. Fill it with the [acceptance kit](#acceptance-kit), or import the decks of `examples/` with `node scripts/content-import.ts --content=examples --apply`.

### Database

The local database is PostgreSQL inside the process, through PGlite, in `.data/pglite`. One process opens that directory at a time: stop the development server before a task that opens it, such as `content:import`. `mise run db:copy-sqlite` copies a SQLite database of `.data/slides.db` into it, and `NUXT_DATABASE_DRIVER=sqlite` keeps the studio on SQLite.

### Worktrees

`mise run worktree -- <branch>` creates a worktree in `../vignettes.wt/`, with its own dependencies, database, content and address, so that several branches run at once. `mise run worktree:remove -- <branch>` deletes the folder, with its uncommitted files, and keeps the branch.

### Two spaces

To serve two spaces on a production build, as `test/e2e/spaces.e2e.ts` does, sign in once to the studio so that the first space has an owner, then:

```bash
export NUXT_SPACE_ADDRESSES=1 NUXT_STUDIO_URL=http://studio.localhost:3000 NUXT_PUBLIC_DECKS_URL=http://slides.localhost:3000
mise run db:migrate
mise run space:rename default atelier --title=Atelier
mise run space:create equipe --title=Équipe --owner=github:<login> --publishes
node .output/server/index.mjs
```

[access.md](access.md#a-space-that-does-not-publish) describes `--publishes`.

## Checks

```bash
mise run check         # lint, types and unit tests
mise run test:e2e      # browser tests, on the production build
mise run test:e2e:site # browser tests of the documentation site
```

The browser tests need `pnpm exec playwright install chromium firefox` once. Each worktree has its own ports, so two worktrees run them at the same time.

The CI checks a pull request into `main` once it leaves draft, with the browser tests in Chromium, and those of the site when the change touches what the site reads. In a stack, it checks the pull request that targets `main`. A push to `staging` builds and deploys the studio without a check: run the three commands before it. On `main`, every check runs, Firefox included, before production is deployed.

A pull request that changes only `docs/` or the Markdown files at the root runs the unit tests that read them, and its merge deploys nothing. The `documentation` job of `.github/workflows/checks.yml` names these tests: add to it a new test that reads one of these files. `docs/theme-system.md` counts as code: the site publishes it, and a plugin holds a copy of it.

The store tests run on SQLite and on PGlite, through `ADAPTERS` of `test/unit/helpers/adapters.ts`. A PGlite instance takes close to 1 GB, so Vitest runs four workers at most.

### Generated files

The tests fail while one of these files differs from its source:

- `node scripts/component-reference.ts` writes the reference of each component from the props, the slots and the JSDoc of its Vue file: in the README of its package between `<!-- component: Name -->` and `<!-- /component -->`, in `component-attributes.ts` for the editor, and in `site/component-reference.ts` for the French site. A JSDoc comment ends with its French text after `@fr`, and takes `@symbol icon` or `@symbol pictogram` before it on a prop that names one.
- `node scripts/deck-plugin.ts` writes the references of the plugins of `plugins/` from the deck format, the READMEs of the packages, [theme-system.md](theme-system.md) and `examples/controle-du-theme.md`.

### The refusals of a route

`test/unit/route-headers.test.ts` reads in the code the refusals that each route of the server can answer, and fails while its `@throws` list others. It follows the calls of the handler through `layers/studio/server`, down to each `createError`, and to each `new Response` that refuses the upgrade of a socket:

- Write the status of a `createError`, and the reason in its `data`, as literal values or as values of a type that lists them. The test stops on another one and names its line.
- A refusal of the access to a deck, of a personal token or of a password stays out of the comments, and [access.md](access.md#the-api) describes it. `isCommon` of `test/unit/helpers/route-refusals.ts` lists them, and `FINDS_ITS_DECK` the routes that cannot reach the limit of decks of a space.
- The test compares the statuses and the codes. The reviewer reads the sentence that follows, and the description of the body and of the answer.

### The documentation

`test/unit/docs-examples.test.ts` checks the deck examples of the documentation, and `test/unit/documentation.test.ts` the links, the paths, the identifiers and the tasks that these documents cite.

## Local acceptance

The author of a branch checks every behaviour it changes with the tests and in a browser. What no measure settles, such as the balance of a layout or the legibility of a slide, is a question of a recette file, `test/recette/<subject>.yaml`, that the author answers from captures:

```yaml
title: Contraste des sections du thème DSFR
decks:
  - slug: recette-sections-dsfr
    file: test/recette/decks/recette-sections-dsfr.md
questions:
  - id: section-bleue
    account: anonymous
    page: /slides/recette-sections-dsfr#/section-bleue
    question: Le titre blanc de la section bleue se lit-il bien à distance ?
  - id: panneau-mise-en-page
    account: editor
    page: /edit/recette-sections-dsfr
    question: Le panneau de mise en page se lit-il bien à côté de la diapositive ?
    steps:
      - click: {text: '## Section bleue'}
      - click: {role: button, name: Mise en page}
```

`decks` lists the trial decks to create, each with a slug that starts with `recette-`. A question names the account that opens the page (`owner`, `editor`, `viewer` or `anonymous`), a path of the studio and the gestures to play before the capture. `layers/studio/shared/recette/branch.ts` holds the schema, with the gestures and their limits.

1. `mise run dev` creates the trial decks and prints the address of the recette of the branch.
2. `mise run recette:capture` captures each question at the width of a computer and of a phone.
3. `/recette/branche` shows each question with its captures and a button that opens its page with its account. A capture older than the last change of the worktree is marked « Capture périmée ».

Once the author approves the recette, a last commit removes the recette file and its trial decks, and the pull request says what was approved.

The development server loads the development build of micromark, which stops on some texts that the production build reads, such as a component right under a list item. Check such a case with a browser test before you report it.

## Acceptance kit

`/recette` holds a data set for every access situation: nine decks, two folders and five accounts, with the checks to make for each one. It opens in development, and on an instance that sets `NUXT_RECETTE_ENABLED=1`, which creates the data set at boot. An instance where the kit is closed removes at boot what the kit created. The kit also opens the [features on trial](architecture.md#features-on-trial) and the choice of an interface theme in the account menu.

An owner of the first space opens the page. Each check has a link that opens its page as the account it concerns, and « Revenir à mon compte » leads back. The button « Réinitialiser » deletes the `recette-` rows and creates them again. To test an account in real time beside another one, open the second in a private window.

A script opens the kit with a personal token of an owner, of the scope `write`: `POST /auth/recette` with the body `as=<persona>&redirect=<path>` answers with the session of the persona, for a role below owner. `mise run recette:session -- <persona>` writes that session to a Playwright storage state. `layers/studio/server/utils/recette.ts` holds the data set.

## Documentation site

`mise run site:dev` serves the site of `site/`: its home page, its documentation, in French and in English, and its sandbox. Its reference section publishes READMEs of the packages and [theme-system.md](theme-system.md), which `site/references.ts` lists.

## Release the command line

A pull request raises `version` in `packages/cli/package.json` and in `packages/vignettes/package.json`, the package that `npx vignettes` runs. Once it is merged, tag its commit of `main`:

```bash
git tag cli-v<version> origin/main
git push origin cli-v<version>
```

`cli-publish.yml` checks the tag and the two versions, runs `check` from the packed command line, and publishes both packages to npm by [trusted publishing](https://docs.npmjs.com/trusted-publishers). It skips a version that npm already holds: when the job fails after the first package, run it again.
