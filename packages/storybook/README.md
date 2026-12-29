# @vignettes/storybook

Shows a story of your Storybook in a slide, live: the slide loads it each time the deck opens.

```markdown
---
title: Design review
storybook: https://storybook.example.com
---

### New button

::StoryFrame{story="button--primary"}
::
```

`storybook` is the address of your Storybook, and `story` is the id of a story.

The [guide](https://vignettes.io/en/docs/writing/storybook-stories) explains how to find these two values, and the [reference](https://vignettes.io/en/docs/reference/components#storybook) lists all attributes.

To use it in a Nuxt application:

```ts
export default defineNuxtConfig({
  modules: ['@vignettes/nuxt', '@vignettes/storybook'],
})
```

## Size of a story

A story is laid out as in a window 1,440 pixels wide, then shrunk to fit. If it looks too small, lower `viewport`: `viewport="600"`.

`ratio` gives the shape of the frame: a name (`desktop`, `wide`, `portrait`…) or a form such as `16/9`. Anything else is ignored without a message, even by `npx vignettes check`.

## Frozen decks

A frozen deck is a fixed copy, made of static files. It holds its stories only if it was made with a built Storybook, `--storybook <folder>`. Otherwise, their frames stop working once that Storybook goes offline.

Name stories by their id: a full address in `src` keeps loading from the online Storybook, even in a frozen copy.

See [how to freeze a deck](https://github.com/ShallowRed/vignettes/blob/main/docs/operations.md#freezing-a-deck).
