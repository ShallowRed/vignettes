# Contributing

[docs/development.md](docs/development.md) describes the setup, the [checks](docs/development.md#checks) to run before a push and the [local acceptance](docs/development.md#local-acceptance) of an interface change. [docs/architecture.md](docs/architecture.md) gives the place of each module.

## Conventions

- Code, comments, commit messages, pull requests and the documentation of the repository are written in English.
- A commit message follows [Conventional Commits](https://www.conventionalcommits.org): `type(scope): subject`, in lowercase after the colon, in the imperative present.
- The texts of the interface are in French and English, with the same keys, in `layers/studio/i18n/locales/` and, for the editor, in `packages/editor/i18n/locales/`.
- A choice that shapes the code has its decision in [docs/decisions](docs/decisions/README.md), and a choice of interface in [docs/design](docs/design/README.md). [0000](docs/decisions/0000-recording-decisions.md) says when to propose one.
- A change to the deck format updates the examples that teach it in the same pull request.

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

`gh pr create --template feature.md` starts from a template in a terminal, and `?template=feature.md` at the end of the address of a new pull request does so on GitHub. The CI refuses a description that differs from its template (`scripts/pull-request-description.ts`). The Revert button of GitHub writes a title `Revert "…"`: rename it `revert: …`.
