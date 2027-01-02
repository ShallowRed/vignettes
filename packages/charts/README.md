# @vignettes/charts

Draws a chart on a slide from CSV data, with [Observable Plot](https://observablehq.com/plot/).

Start with the example of the [guide](https://vignettes.io/en/docs/writing/components#comparing-measures-in-a-chart). The [reference](https://vignettes.io/en/docs/reference/components#chart) lists all attributes.

To use it in a Nuxt application, add both modules:

```ts
export default defineNuxtConfig({
  modules: ['@vignettes/nuxt', '@vignettes/charts'],
})
```

You describe a chart with the names of Observable Plot, but only part of its options are accepted: no function, no link. The editor and `npx vignettes check` report an option that is not accepted.

## Several measures side by side

To compare measures in different units, list columns of your CSV data in `panels`: the same chart is drawn once per column. In `marks`, `$panel` stands for the column being drawn.

````markdown
::Chart
---
alt: "Two bar charts. Scripts in kB: HTMX 54, Alpine.js 78. Performance score: 85, 81."
marks:
  - { mark: barX, x: $panel, y: approach, sort: { y: null } }
  - { mark: text, x: $panel, y: approach, text: $panel, textAnchor: start, dx: 6 }
panels:
  - { field: scripts, title: Scripts, subtitle: in kB }
  - { field: score, title: Performance score, subtitle: out of 100 }
---
```csv
approach,scripts,score
HTMX,54,85
Alpine.js,78,81
```
::
````

## Bars

Bars stand on a line at zero, and the names of their rows or columns have no title. Give a title with `label` on the scale: `y: { label: Approach }`.

## Colors

Without a color, a chart takes the main color of the theme. In a mark (one layer of a chart, such as bars or text), `fill` and `stroke` take either:

- a column, which gives one color per category
- a color: `red`, `#c00`, `var(--accent)`

## Accepted values

- `mark`: `barX`, `barY`, `dot`, `line`, `lineX`, `lineY`, `areaY`, `text`, `ruleX`, `ruleY`, `tickX`, `tickY`, `cell`
- `curve`: `linear`, `step`, `step-after`, `step-before`, `monotone-x`, `monotone-y`, `natural`, `basis`, `cardinal`, `catmull-rom`
- `textAnchor`: `start`, `middle`, `end`
- `lineAnchor`: `top`, `middle`, `bottom`
- `fontWeight`: `normal`, `bold`, or a number
- `reduce`, inside `sort`: `first`, `last`, `count`, `distinct`, `sum`, `min`, `max`, `mean`, `median`, `mode`
- `axis` of a scale: `top`, `bottom`, `left`, `right`, or `null` to hide it
- `type` of `x`, `y`, `fx` or `fy`: `linear`, `log`, `sqrt`, `band`, `point`
- `type` of `color`: `categorical`, `ordinal`, `linear`, `sqrt`, `log`
- `scheme` of `color`: `observable10`, `tableau10`, `category10`, `blues`, `greens`, `oranges`, `purples`, `reds`, `greys`, `viridis`, `rdbu`, `rdylbu`

## What to watch for

Nothing reports these:

- `"1,234"` is read as 1.234, because a comma is a decimal mark. Write `1234` or `1 234`.
- A unit in a cell, such as `54 kB`, turns its whole column into text. Put the unit in the title.
- A `height` that is too small makes names overlap. Without `height`, a chart takes the room it needs.
