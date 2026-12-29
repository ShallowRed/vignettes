# @vignettes/freeze

Builds one deck into a static bundle that holds its page, its theme, its images and its stories, and needs no server or database.

```ts
import { buildFreezeDescriptor, freezeDeck } from '@vignettes/freeze'

const descriptor = buildFreezeDescriptor({ alias: 'my-deck', slug: 'my-deck' }, { theme: 'dsfr' })

freezeDeck({
  root: process.cwd(),
  descriptor,
  raw: markdown,
})
```

The caller brings the deck, and publishes the directory that `freezeDeck` returns. `build` names the command that generates the static site, `pnpm generate` by default, and `deckPath` where that site puts the deck page, `slides/<slug>` by default. The package builds the application for this deck alone, copies the theme and the images that the deck uses, makes the addresses of the stylesheets relative, embeds a built Storybook for a deck that shows stories, and writes the Markdown and a record of its origin beside the output.

`readBundleConfig` from `@vignettes/freeze/bundle` reads the environment the build sets, and belongs in the host's Nuxt configuration.
