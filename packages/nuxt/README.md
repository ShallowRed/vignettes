# @vignettes/nuxt

A Nuxt module that shows a deck, a set of slides written in Markdown, with [reveal.js](https://revealjs.com). It is part of [Vignettes](https://vignettes.io), an open source studio where teams write and publish slide decks.

It is not on npm: use it from inside the [repository](https://github.com/ShallowRed/vignettes).

## Set up

In `nuxt.config.ts`:

```ts
import { DECK_HIGHLIGHT, DECK_HIGHLIGHT_ALIAS } from '@vignettes/nuxt/build/highlight'

export default defineNuxtConfig({
  modules: ['@nuxtjs/mdc', '@vignettes/nuxt'],
  alias: DECK_HIGHLIGHT_ALIAS,
  mdc: { highlight: DECK_HIGHLIGHT },
})
```

The two constants give MDC the languages and colors of code blocks.

## Show a deck

1. Provide a route, `/api/presentations/<slug>`, that answers `{ content }`: the Markdown of a deck. To use another address, pass it to `usePresentation` as a second argument.

2. Create a page with a `slug` parameter:

```vue
<script setup lang="ts">
const { presentationData } = usePresentation(useRoute().params.slug as string)
</script>

<template>
  <RevealPresentation
    v-if="presentationData"
    :theme="presentationData.metadata.theme"
    :config="presentationData.metadata.reveal"
    :code="presentationData.metadata.code"
    :lang="presentationData.metadata.lang"
  >
    <RevealSlides :presentation-data="presentationData" />
  </RevealPresentation>
</template>
```

A deck takes the height of the window. To show it among other content, set the CSS variable `--vignettes-deck-height` on an element around it.

## Write a deck

- [Syntax](https://vignettes.io/en/docs/writing/syntax)
- [Components and their attributes](https://vignettes.io/en/docs/reference/components)

## Change how it looks

Put themes in a `themes/` folder of your application: they are compiled when Nuxt starts. See [how to write a theme](https://github.com/ShallowRed/vignettes/blob/main/docs/theme-system.md).

Mermaid diagrams take the colors and font of the theme. To change the settings of one diagram, start it with a line `%%{init: …}%%`.

## Add more

Other Nuxt modules add content to decks:

- [`@vignettes/schemas`](https://github.com/ShallowRed/vignettes/blob/main/packages/schemas/README.md): diagrams
- [`@vignettes/charts`](https://github.com/ShallowRed/vignettes/blob/main/packages/charts/README.md): charts
- [`@vignettes/storybook`](https://github.com/ShallowRed/vignettes/blob/main/packages/storybook/README.md): Storybook stories
