# Development

`mise tasks` lists every command.

## Checks

`mise run check` runs lint, types and unit tests. A Git hook runs it before each push. It leaves out browser tests, which need this once:

```bash
pnpm exec playwright install chromium firefox
```

- `mise run test:e2e` tests the studio, the app where teams write decks.
- `mise run test:e2e:site` tests the documentation website.

`pnpm test:e2e` alone tests the last version that was built, not your current code.

GitHub runs these checks on a pull request only if it targets `main` and is marked ready for review.

GitHub spreads the tests of the studio over several machines, a whole file on one machine, so the longest file sets how long the checks take. Three rules keep them short:

- Test in the browser what needs a browser, and the rest in `test/unit/`.
- Add a browser test to the file of its subject.
- Split by subject a file that takes much longer than the others.

Every Monday, `.github/workflows/scheduled-checks.yml` lists the browser tests of `main` that passed only on a second try. Repair them: the cause may be in the product.

Pushing to the branch `staging` deploys a test server without any check: run the three `mise` commands above first. Merging into `main` deploys production, unless only documentation or its website changed.

If you add a test that reads documentation, add it to the job `documentation` of `.github/workflows/checks.yml`. Otherwise it does not run when a pull request changes only documentation.

## Worktrees

`mise run worktree -- <branch>` creates a worktree with its own dependencies, database and address.

`mise run worktree:remove -- <branch>` deletes the folder, including files you have not committed. The branch stays.

## Texts written in code

Some texts are copied to other places, and tests fail when a copy is out of date.

Many package READMEs are also pages of vignettes.io (`site/references.ts` lists them). The agent plugins in `plugins/` copy some of them, with [theme-system.md](theme-system.md) and three English pages of `site/content/`. After changing one, run:

```bash
node scripts/deck-plugin.ts
```

The [reference of components](https://vignettes.io/en/docs/reference/components) comes from comments in each Vue file: English first, then French after `@fr`. After changing one, run:

```bash
node scripts/component-reference.ts
node scripts/deck-plugin.ts
```

## Local acceptance

Local acceptance is how the person who asked for a change to a screen judges it before it is pushed.

Write what only a person can judge, as questions, in `test/recette/<subject>.yaml`:

```yaml
title: Contrast of section slides
decks:
  - slug: recette-sections
    file: test/recette/decks/recette-sections.md
questions:
  - id: section-title
    account: editor
    page: /edit/recette-sections
    question: Is the title easy to read on the blue background?
```

`layers/studio/shared/recette/branch.ts` describes each key, with those that click or type before the screenshot.

1. `mise run dev` starts the studio and prints the address of the questions.
2. `mise run recette:capture` takes a screenshot for each question, at computer and phone width.
3. `/recette/branche` shows the screenshots and marks those taken before the last change.

Once the person agrees, delete the file and its trial decks in a last commit.

## Acceptance kit

The page `/recette` of your local studio creates decks, folders and accounts to try every access right, and lists what to check with each account.

## Release the command line

In a pull request, raise `version` in both `packages/cli/package.json` and `packages/vignettes/package.json`. Once it is merged, tag that commit of `main`:

```bash
git tag cli-v<version> origin/main
git push origin cli-v<version>
```

GitHub then publishes both packages to npm. If it fails halfway, run the job again: it skips what npm already has.
