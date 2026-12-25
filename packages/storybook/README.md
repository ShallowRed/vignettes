# @vignettes/storybook

Embeds a live Storybook story in a slide. The slide loads the story from the published Storybook, and shows the component as that Storybook renders it when the deck opens.

```bash
pnpm add @vignettes/storybook
```

```ts
export default defineNuxtConfig({
  modules: ['@vignettes/nuxt', '@vignettes/storybook'],
})
```

The module registers `STORYBOOK_EXTENSION`, exported by `@vignettes/storybook/extension`, with `registerDeckExtension` of `@vignettes/core/deck`, in a plugin of the application and in a server plugin. The extension adds to the deck format the `story` media scheme, the `storybook` key of the frontmatter, the `StoryFrame` and `Screens` components, and the check of the stories.

A deck names its Storybook root under the `storybook` key, and each embed names a story id:

```yaml
---
title: A deck
storybook: https://storybook.example.com
---
```

## One story beside the text

A `src` of the `:layout` annotation written `story:<id>` resolves to `<storybook>/iframe.html?id=<id>&viewMode=story` and renders as an iframe:

```markdown
### My component, live

:layout{media="right" size="2/3" src="story:home-scenario-a--page" lightbox}

What we are testing, next to the live story.
```

The id is the Storybook story id, `<componentId>--<storyName>`. `lightbox` lets a click open the story full-screen. A slide whose deck has no `storybook` key shows no media.

The core reads `:layout{story=<id>}` as `:layout{src="story:<id>"}` until 2027-12-04, and the editor of the studio converts it.

## Several screens side by side

`Screens` lays its `StoryFrame` children in a row. An iframe renders at its logical width and the frame scales it down to fit, so the frame shows the whole page. `StoryFrame` also works on its own in a slide body, without `Screens`.

A screen takes clicks from the first click on it: a story whose `play` function clicks, types or opens a drawer leaves the keyboard to the deck and to the editor. The first click on the screen outlines it and lets the next clicks reach the page; the pointer back on the slide, a click outside the screen or the next slide gives the keyboard back to the deck. A screen with `lightbox` opens full-screen on that first click.

## A slide made of screens

`:layout{screen}` gives the screens of the body the whole height the heading leaves, and keeps the heading to one line. A screen without `ratio` fills its room; with a `ratio`, it takes the largest size at that ratio, with its caption under it. `heading="hidden"` gives the screens the whole slide, and the notes hold the text:

```markdown
### Changer d'étape

:layout{screen}

::::Screens{cols="2"}
::StoryFrame{story="kanban--today" label="Aujourd'hui"}
::
::StoryFrame{story="kanban--proposal" label="Proposition"}
::
::::

::Notes
What the two screens show.
::
```

Side by side, two screens at `ratio="desktop"` keep the height their width allows; without `ratio`, each one shows the page at `viewport` width over the whole height.

### Screens

<!-- component: Screens -->

```markdown
:::Screens{cols="2"}
::StoryFrame{story="story-id" label="Screen 1" lightbox}
::
::StoryFrame{story="another-story-id" label="Screen 2" lightbox}
::
:::
```

Attributes:

- `cols` (`string | number`): Column count; defaults to an even auto-fit row.
- `gap` (`string`): CSS gap between the frames.
- `align` (`'start' | 'center' | 'stretch'`, default `'stretch'`): Vertical alignment of the frames in their row.

Content: The `::StoryFrame` blocks.

<!-- /component -->

### StoryFrame

<!-- component: StoryFrame -->

```markdown
::StoryFrame
---
story: "story-id"
ratio: "16/9"
viewport: "760"
label: "Label"
lightbox: true
---
::
```

Attributes:

- `story` (`string`): Storybook story id (`<componentId>--<storyName>`).
- `src` (`string`): Explicit URL, used when `story` is absent.
- `type` (`'iframe' | 'image'`): Kind of media; without it, a story or an address is a page, and an address that ends with an image extension an image.
- `fit` (`'cover' | 'contain'`, default `'cover'`): CSS `object-fit` of an image in the frame.
- `ratio` (`string`): Aspect ratio: a name (`desktop` 16/10, `wide` 16/9, `classic` 4/3, `photo` 3/2, `square`, `mobile` 9/16, `portrait` 3/4) or a ratio such as `16/9`. Without it, the frame is `wide` outside a gallery, and fills its room on a `:layout{screen}` slide.
- `viewport` (`string | number`): Logical width (px) the iframe renders at before scaling; a higher value shows more of the page.
- `previewWidth` (`string | number`): Another name of `viewport`, read in the existing presentations.
- `raw` (`boolean`, default `false`): Renders the frame at its native size, without scaling.
- `label` (`string`): Caption under the frame; overrides the default slot.
- `lightbox` (`boolean`, default `false`): Opens the screen full-screen on click.
- `title` (`string`): Accessible title of the frame, or the text alternative of an image.
- `grow` (`boolean`, default `false`): Lets the frame grow to fill the available height, in a gallery.
- `hint` (`string`): Incentive text shown beside the frame to invite interaction.
- `href` (`string`): Optional link shown under the frame to open the live story or page in a new tab; accepts a URL or `story:<id>`.

Content: The caption under the frame, in markdown.

<!-- /component -->

## Checking the stories

`vignettes check` and `vignettes push` read `<storybook>/index.json` and check each story the deck cites, in a `src="story:<id>"` of `:layout`, in the `story` of a `StoryFrame`, or in a `href="story:<id>"` link on a `StoryFrame`. The reference of `@vignettes/cli` describes the three codes they report, `story-unknown`, `story-storybook-missing` and `story-unchecked`, with their severity. A warning lets `vignettes push` publish the deck.

## Frozen decks

`@vignettes/freeze` copies a built Storybook into the bundle and rewrites the embeds to point at that copy, so a frozen deck renders its stories from the bundle.
