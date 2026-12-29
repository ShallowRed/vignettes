<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="site/public/logo/vignettes-logo-negatif.svg">
    <img alt="Vignettes" src="site/public/logo/vignettes-logo-couleur.svg" width="280">
  </picture>
</h1>

Vignettes is a self-hosted studio for slide decks written in Markdown. A team writes its decks together in the browser, with components for quotes, diagrams, charts and live Storybook stories, and publishes each one for everyone, behind a password or for named people.

[Website](https://vignettes.io) · [Documentation](https://vignettes.io/en/docs) · [Playground](https://vignettes.io/en/playground) · [Command line on npm](https://www.npmjs.com/package/@vignettes/cli)

![The editor: Markdown on the left, the rendered slide on the right](docs/assets/editor.png)

## A deck

A deck is one Markdown file. `---` starts a slide, `----` a vertical one, and the frontmatter names the theme:

```markdown
---
title: My deck
theme: dsfr
---

# Title slide

---

## First section

::Quote{author="Ada Lovelace"}
The engine might compose elaborate pieces of music.
::
```

The [guide for authors](https://vignettes.io/en/docs) teaches the format, and [examples/vignettes-demo.md](examples/vignettes-demo.md) is a complete deck.

## Local setup

[mise](https://mise.jdx.dev) installs Node and pnpm and runs the tasks of the repository:

```bash
git clone https://github.com/ShallowRed/vignettes.git
cd vignettes
mise install
mise run setup
mise run dev:nuxt
```

The studio runs at http://localhost:3000, and http://localhost:3000/auth/dev-login?role=owner signs you in as an owner. Open `/recette` and press Create to fill the catalog with example decks. [docs/development.md](docs/development.md) describes the other tasks.

## Packages

[`@vignettes/cli`](packages/cli/README.md), the command line that checks, publishes and pulls decks, is on npm: `npx vignettes check talk.md` runs it. The other packages are used from this repository:

- [`@vignettes/nuxt`](packages/nuxt/README.md): the Nuxt module that renders a deck, with the generic components.
- [`@vignettes/schemas`](packages/schemas/README.md), [`@vignettes/charts`](packages/charts/README.md) and [`@vignettes/storybook`](packages/storybook/README.md): the diagram, chart and Storybook components.
- [`@vignettes/theme-kit`](packages/theme-kit/README.md) and [`@vignettes/theme-dsfr`](packages/theme-dsfr/README.md): the base of every theme, and the theme of the French state design system.
- [`@vignettes/core`](packages/core/README.md): the deck format, without a framework.
- [`@vignettes/pptx`](packages/pptx/README.md), [`@vignettes/freeze`](packages/freeze/README.md) and [`@vignettes/typographie`](packages/typographie/README.md): the PowerPoint export, the static bundle of a deck and French typography.

## Documentation

- [Architecture](docs/architecture.md): the layers, the boundaries and the data flow.
- [Access](docs/access.md): who opens, edits and shares a deck, and the rules of the API.
- [Themes](docs/theme-system.md): the manifest, the tokens and the compilation of a theme.
- [Operations](docs/operations.md): configuring, deploying and filling an instance.
- [Development](docs/development.md): the tasks, the tests and the releases.
- [Decisions](docs/decisions/README.md) on the code and [on the interface](docs/design/README.md), with their reasons.

[CONTRIBUTING.md](CONTRIBUTING.md) gives the conventions of a change, and [SECURITY.md](SECURITY.md) says how to report a vulnerability.

## License

[MIT](LICENSE)
