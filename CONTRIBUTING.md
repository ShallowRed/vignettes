# Contributing

[README.md](README.md) describes the setup and the layout of the repository.

## Checks

```bash
mise run check         # eslint, vue-tsc and the unit tests
mise run test:e2e      # playwright, on the production build
mise run test:e2e:site # playwright, on the generated documentation site
```

The end-to-end suite needs its browsers once: `pnpm exec playwright install chromium firefox`. Each worktree has its own ports for the servers of the suite (`test/e2e/fixtures/ports.ts`), so two worktrees can run it at the same time; when the suite of another worktree already answers on one of them, Playwright stops and names the address.

`mise run setup` installs a git `pre-push` hook that runs `mise run check`. The CI checks a pull request into `main` once it leaves draft, with the end-to-end tests in Chromium, those of the documentation site when the pull request touches what the site reads; a pull request higher in a stack is checked when it targets `main`. A push to `staging` builds and deploys the studio without checking, so run the commands above before it. `main` runs every check, Firefox included, before it deploys production.

## Local acceptance

The author of a branch checks every behaviour the branch changes: unit tests, end-to-end tests, the in-app browser. What no measure settles, such as the rendering of a theme, the balance of a layout or the legibility of a slide, the author judges from captures, written as questions in a recette file `test/recette/<subject>.yaml` whose subject is written in lowercase letters, digits and hyphens:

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

`decks` lists the trial decks to create, each with a slug that starts with `recette-` and a `.md` deck file of the repository, whose frontmatter gives the status, the theme and the folder. Each question has an `id`, unique in its file, the account that opens the page (`owner`, `editor`, `viewer` or `anonymous`), the page of the studio and the question, in 200 characters at most. The page is any path of the studio, with its query and its fragment: `/edit/<slug>`, `/slides/<slug>` for the published version, `/slides/<slug>?draft` for the working draft. `#/<slide-id>` opens a slide by its id, and `#/1` opens the second slide by its index from zero. On an instance that serves its decks from their own origin, the studio redirects a deck page there and keeps the account of the question.

`steps` lists the gestures the capture plays before its picture: `click` an element by its role and accessible name, or by its exact text; `press` a key, by its Playwright name, with `repeat` from 1 to 20; `type` a text. A gesture whose target matches no element or several fails the capture. `full: true` captures the whole page beyond the window. `layers/studio/shared/recette/branch.ts` holds the schema, and `test/unit/recette-branch.test.ts` validates every recette file of the repository.

`mise run dev` creates the trial decks missing from the database of the worktree, prints, once the studio answers, the address of the catalog signed in as owner and the address of the recette of the branch: `https://<host>/auth/dev-login?role=owner&redirect=/recette/branche`, plus the Tailscale address under `PORTLESS_TAILSCALE=1`. `mise run recette:capture` then republishes the trial decks from their file and captures each question as its account, at the width of a computer and of a phone, in `.data/recette/captures/` of the worktree. The page `/recette/branche` lists the recette files the branch adds or changes since `origin/main`, committed or not, for a stack those of every branch of the stack, and shows each question with its two captures, its gestures and a button that opens its page in a new tab with its account. A capture taken before the last change of the worktree is marked « Capture périmée ». The button « Recréer les présentations d'essai » replaces the trial decks with their file.

The studio of `mise run dev` loads the development build of micromark, which stops on some texts that the production build reads, such as a component written right under a list item: the preview then keeps its last readable version. Before you report such a case as a defect, check it with an end-to-end test, which runs on the production build (`mise run test:e2e`).

Once the author approves the recette, they remove the recette file and its trial decks in a last commit, which the top branch of a stack carries, and the pull request says what they approved. A branch without a visual judgment has no recette file: its pull request says what was checked and how.

## Conventions

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `type(scope): subject`, lowercase after the colon, imperative present, in English.

Code, code comments, commit messages and pull requests are written in English. The texts of the interface are in `layers/studio/i18n/locales/` and, for the editor, in `packages/editor/i18n/locales/`, in French and English with the same keys.

## Pull requests

The title of a pull request follows the convention of the commit messages: a squash merge makes it the subject of the commit in `main`. Its description is in English, in titled sections, and starts from one of the three templates of `.github/PULL_REQUEST_TEMPLATE/`. Each type of title has its template, and each template has its required sections:

- `feature.md` for `feat`, `refactor` and `perf`: `Description`, `Changes`, `Testing`;
- `fix.md` for `fix`: `Context`, `Description`, `Testing`;
- `maintenance.md` for `build`, `chore`, `ci`, `docs`, `revert`, `style` and `test`: `Description`, `Testing`.

Each template accepts the other sections. The sections follow the order `Context`, `Description`, `Changes`, `Testing`, `Follow-up`.

- `Context`: the defect or the earlier state of the product, in the past tense.
- `Description`: one sentence, which starts with the action of the pull request on the product (Adds, Fixes, Replaces, Removes) and names the behaviour it delivers.
- `Changes`: a list, one full sentence per changed element, with its subject and its verb.
- `Testing`: the command to run or the gesture to make, then the result to get.
- `Follow-up`: what remains to do, with the issue that tracks it when there is one.

In a terminal, `gh pr create --template feature.md` opens the editor of the description with a template of `main`, and `?template=feature.md` at the end of the address of a new pull request on GitHub fills its description ([query parameters of a pull request](https://docs.github.com/en/pull-requests/reference/using-query-parameters-to-create-a-pull-request)). The workflow `pull-request-description.yml` runs `scripts/pull-request-description.ts` on each pull request, and fails while the description differs from its template; `test/unit/pull-request-description.test.ts` lists the cases it refuses and compares the list of the templates above to the script. The Revert button of GitHub writes a title `Revert "…"`: rename it `revert: …`.

## Releasing the command line

A pull request raises `version` in `packages/cli/package.json` and in `packages/vignettes/package.json`, the package that `npx vignettes` runs. Once it is merged, tag its commit of `main` `cli-v<version>` and push the tag:

```bash
git tag cli-v0.2.0 origin/main
git push origin cli-v0.2.0
```

`cli-publish.yml` checks that the tag is on `main` and names the version of both packages, packs them, runs `check` from the packed command line, and publishes `@vignettes/cli`, then `vignettes`, to npm by [trusted publishing](https://docs.npmjs.com/trusted-publishers): on npmjs.com, each package names this repository and `cli-publish.yml` as its trusted publisher. The job skips a version that npm already holds: when it fails after publishing `@vignettes/cli`, rerun its failed job to publish `vignettes`.
