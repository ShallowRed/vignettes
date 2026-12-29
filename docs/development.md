# Development

[mise](https://mise.jdx.dev) installs the tools and runs the tasks, which `mise tasks` lists.

## Setup

`mise run setup` writes `.env`, installs the dependencies, creates the database and a `pre-push` hook that runs `mise run check`. Then start the studio:

- `mise run dev:nuxt` serves it at http://localhost:3000.
- `mise run dev` serves it over https behind [portless](https://github.com/vercel-labs/portless), and prints the addresses to open, signed in. `PORTLESS_TAILSCALE=1` adds one for the other machines of the tailnet.

`/auth/dev-login?role=owner` signs in without OAuth. The [acceptance kit](#acceptance-kit) fills the catalog.

The local database is PostgreSQL inside the process, in `.data/pglite`, which one process opens at a time: stop the server before a task such as `content:import`.

`mise run worktree -- <branch>` creates a worktree with its own dependencies, database and address. `mise run worktree:remove -- <branch>` deletes the folder, with its uncommitted files, and keeps the branch.

## Checks

```bash
mise run check         # lint, types and unit tests
mise run test:e2e      # browser tests, on the production build
mise run test:e2e:site # browser tests of the documentation site
```

The browser tests need `pnpm exec playwright install chromium firefox` once.

The CI checks a pull request into `main` once it leaves draft. A push to `staging` deploys without a check: run the three commands before it. On `main`, every check runs, Firefox included, before production is deployed.

A pull request that changes only `docs/` or the Markdown files at the root runs the tests that read them, which the `documentation` job of `.github/workflows/checks.yml` names: add a new one there.

### Generated files

The tests fail while one of these files differs from its source:

- `node scripts/component-reference.ts` writes the reference of each component, in its README, in `component-attributes.ts` and in `site/component-reference.ts`, from the props and the slots of its Vue file. Their JSDoc ends with its French text after `@fr`, and takes `@symbol icon` or `@symbol pictogram` before it on a prop that names one.
- `node scripts/deck-plugin.ts` writes the references of `plugins/` from the READMEs of the packages, [theme-system.md](theme-system.md) and `examples/controle-du-theme.md`.

### The codes of a route

`test/unit/route-headers.test.ts` follows each handler down to its `createError` calls, and fails while its `@throws` list other codes. Write the status and the reason of a refusal as literal values, or as values of a type that lists them.

## Local acceptance

What no measure settles, such as the balance of a layout, is a question of a recette file, `test/recette/<subject>.yaml`, that the author of the branch answers from captures:

```yaml
title: Contraste des sections du thème DSFR
decks:
  - slug: recette-sections-dsfr
    file: test/recette/decks/recette-sections-dsfr.md
questions:
  - id: panneau-mise-en-page
    account: editor
    page: /edit/recette-sections-dsfr
    question: Le panneau de mise en page se lit-il bien à côté de la diapositive ?
    steps:
      - click: {text: '## Section bleue'}
      - click: {role: button, name: Mise en page}
```

`layers/studio/shared/recette/branch.ts` holds the schema, with the accounts and the gestures.

1. `mise run dev` creates the trial decks and prints the address of the recette.
2. `mise run recette:capture` captures each question at the width of a computer and of a phone.
3. `/recette/branche` shows the captures, and marks those older than the last change.

Once the author approves, a last commit removes the recette file and its trial decks, and the pull request says what was approved.

## Acceptance kit

`/recette` creates decks, folders and accounts for every access situation, with the checks to make for each one. It opens to an owner of the first space, in development or with `NUXT_RECETTE_ENABLED=1`. Each check has a link that opens its page as the account it concerns, and « Revenir à mon compte » leads back.

`mise run recette:session -- <persona>` gives a script the session of an account of the kit, below owner.

## Documentation site

`mise run site:dev` serves the site of `site/`. Its reference section publishes the files that `site/references.ts` lists, [theme-system.md](theme-system.md) included.

## Release the command line

A pull request raises `version` in `packages/cli/package.json` and in `packages/vignettes/package.json`. Once it is merged, tag its commit of `main`:

```bash
git tag cli-v<version> origin/main
git push origin cli-v<version>
```

`cli-publish.yml` publishes both packages to npm, and skips a version that npm already holds: when it fails after the first package, run it again.
