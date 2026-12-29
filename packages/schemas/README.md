# @vignettes/schemas

Components that explain a system on a slide, with boxes, arrows and steps.

- `Scheme`: steps in a row
- `Diagram`: boxes and arrows
- `Sequence`: messages between participants
- `JsonTour`: a file commented part by part

See [examples](https://vignettes.io/en/docs/writing/components#explaining-a-system) and [all attributes](https://vignettes.io/en/docs/reference/components#diagrams).

To use them in a Nuxt application:

```ts
export default defineNuxtConfig({
  modules: ['@vignettes/nuxt', '@vignettes/schemas'],
})
```

## When something does not show

These mistakes give no error, neither in the editor nor from `npx vignettes check`:

- An `Edge` is an arrow between two `Node` boxes. It is not drawn when its `from` or `to` matches no `id`.
- `color` takes a CSS color, such as `#2a7f62` or `oklch(55% 0.1 160)`, or a name from the theme: `blue`, `green`, `yellow`, `orange`, `brown`, `pink`, `purple`, `grey`, plus those a theme adds. Any other name, `red` for instance, gives the main color of the theme.
- A pictogram that does not exist leaves an empty image. Pictograms are SVG files in `public/pictograms`, served at `/pictograms/<folder>/<name>.svg`.

## Comment a file over several slides

Repeat `JsonTour` on each slide with a single `Zone` (a commented part of the file):

- `:fragments="false"` on `JsonTour` shows the zone at once.
- `:current="true"` on `Zone` frames it as the current step.
