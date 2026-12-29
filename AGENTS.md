# Vignettes

Instructions for coding agents working in this repository. Read the documents that a change touches:

- [docs/architecture.md](docs/architecture.md): where things are, and what breaks without an error: components, spaces, migrations, the single process and the scripts of a deck.
- [docs/access.md](docs/access.md): who opens, edits and shares a deck.
- [docs/theme-system.md](docs/theme-system.md): the manifest and the styles of a theme.
- [docs/development.md](docs/development.md): the checks, the generated files, the local acceptance and the releases.
- [docs/operations.md](docs/operations.md): the configuration, the deployment and the content of an instance.
- [CONTRIBUTING.md](CONTRIBUTING.md): the conventions of a commit and of a pull request.
- [docs/decisions](docs/decisions/README.md) and [docs/design](docs/design/README.md): the decisions on the code and on the interface, each with its reasons and its check. [0000](docs/decisions/0000-recording-decisions.md) says how to propose one.

To write a deck, use the `vignettes-decks` plugin of `plugins/`; to write a theme, the `vignettes-themes` plugin.

## Working with the author

The author is the person you work with.

- Before you open a pull request, look for an open one on the same subject with `gh pr list`, and add to it. A stack is one pull request, or pull requests that follow each other, built with `gh stack` from the `github/gh-stack` extension.
- Keep the commits local until `mise run check` passes and the author approves the change on the local studio.
- Check every behaviour the change touches yourself, with the unit tests, the end-to-end tests and the in-app browser. Write in the [recette file](docs/development.md#local-acceptance) the visual judgments that no measure settles, as questions. Without one, tell the author what you checked and how.
- Give the author the recette address that `mise run dev` prints, once no capture is missing or stale. The author answers in the conversation and names a question by its `id`. When they work on another machine of the tailnet, run `PORTLESS_TAILSCALE=1 mise run dev` and give the Tailscale address.
- The author tries a documentation change with `mise run site:dev`, and it goes to `main` from its pull request.

## Pushes

Once the author approves:

1. Remove the recette file and its trial decks in a last commit on the top branch, and run `mise run test:e2e`.
2. Push the stack once, and open or update its pull request with the template for the type of its title.
3. Push the top branch to `staging`, without asking again, interface changes included. When `origin/staging` holds commits the top branch lacks, use `--force-with-lease` if they come from an earlier version of the top branch or from pull requests merged into `main`; otherwise ask the author.

Merging into `main` deploys production: wait for the explicit approval of a maintainer.
