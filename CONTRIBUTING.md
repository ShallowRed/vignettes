# Contributing

## Conventions

Write code, comments, commits, pull requests and repository documentation in English.

The interface is in French and English. Add each text in both languages, in `layers/studio/i18n/locales/`, or in `packages/editor/i18n/locales/` for the editor.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `type(scope): subject`.

[docs/development.md](docs/development.md) says how to run checks, and how a change to a screen is shown to its author before a push.

A choice that others will have to live with, in code or in the interface, is written as a decision: a document in [docs/decisions](docs/decisions/README.md) or [docs/design](docs/design/README.md). Propose it with the status `proposed`, in the same pull request or in one of its own. [Recording decisions](docs/decisions/0000-recording-decisions.md) says when and how.

## Pull requests

Give your pull request a title in the same form as a commit message. Commits are squashed and the description is dropped, so only the title stays in `main`.

Start the description from a template, chosen by the type in the title:

- `feature.md` for `feat`, `refactor` and `perf`
- `fix.md` for `fix`
- `maintenance.md` for any other type

In a terminal:

```sh
gh pr create --template feature.md
```

On GitHub, add `?template=feature.md` to the address of the new pull request.

Each template explains its sections. A check on GitHub names what is missing.

GitHub's Revert button writes a title that this check refuses: change it to `revert: …`.
