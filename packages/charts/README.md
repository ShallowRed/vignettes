# @vignettes/charts

Draws a chart on a slide with [Observable Plot](https://observablehq.com/plot/), from a description written in the YAML head of the block and CSV data written in its content. Each chart carries a text alternative and a data table that screen readers read.

```bash
pnpm add @vignettes/charts
```

```ts
export default defineNuxtConfig({
  modules: ['@vignettes/nuxt', '@vignettes/charts'],
})
```

## A chart

The YAML head describes the chart with the names of Observable Plot: `marks` lists the marks, each `{ mark, …options }`, whose channels (`x`, `y`, `fill`, `text`…) name columns of the data. The content holds one fenced code block in `csv`, its first row naming the columns.

````markdown
::Chart
---
alt: "Script weight by approach, in kB: HTMX 54, Alpine.js 78, Vue islands 115, Astro 305."
marginLeft: 120
marks:
  - { mark: barX, x: scripts, y: approach }
  - { mark: text, x: scripts, y: approach, text: scripts, textAnchor: start, dx: 6 }
---
```csv
approach,scripts
HTMX,54
Alpine.js,78
Vue islands,115
Astro,305
```
::
````

The marks are `barX`, `barY`, `dot`, `line`, `lineX`, `lineY`, `areaY`, `text`, `ruleX`, `ruleY`, `tickX`, `tickY` and `cell`. A mark takes its channels, the style options `dx`, `dy`, `textAnchor`, `lineAnchor`, `fontSize`, `fontWeight`, `fillOpacity`, `strokeOpacity`, `strokeWidth`, `inset` and its sides, `curve`, and `sort`, as in Plot. An option that takes a function in Plot, or a link, cannot be written in a deck. An option outside these lists, a column that the data lacks or a CSV that cannot be read is an error: the editor and `vignettes check` mark it, and the studio refuses to publish the deck.

## Panels

`panels` draws the same marks once per column of the data, side by side, each on its own scale, for measures in different units. In a mark, `$panel` names the column of the panel. The first panel shows the axis of the categories, and the rows of the panels line up:

````markdown
::Chart
---
alt: "Two bar charts, approaches 1 to 3. Scripts in kB: 54, 78, 115. Performance score: 85, 81, 82."
marginLeft: 120
marks:
  - { mark: barX, x: $panel, y: approach }
  - { mark: text, x: $panel, y: approach, text: $panel, textAnchor: start, dx: 6 }
panels:
  - { field: scripts, title: Scripts, subtitle: in kB }
  - { field: score, title: Performance score, subtitle: out of 100 }
---
```csv
approach,scripts,score
1 · HTMX,54,85
2 · Alpine.js,78,81
3 · Vue islands,115,82
```
::
````

With several panels, a mark takes no `sort`: each panel would sort its rows by its own column. The `domain` of the scale of the categories gives their order.

## The data

The block follows RFC 4180: a cell holding a comma, a quote or a line break goes between quotes, and a quote inside doubles. A column whose cells are all numbers is numeric: a number takes a decimal comma or point and may group its digits by three with a space, so `"4,1"`, `4.1` and `1 179` are numbers. A column that mixes the comma and the point as decimal mark is reported, since `1,234` reads 1.234. A date stays a text. The chart writes its numbers in the language of the deck.

## Accessibility

`alt` gives the chart its accessible name: write what the chart shows, with its values. Under the chart, the component writes the data as a table, hidden on screen and read by screen readers, with the cells as the block writes them. The table is in the HTML of the server render, so a frozen deck and a reader without JavaScript keep it.

## Colors

A mark without a color takes the accent of the theme. A color channel on a text column draws categories in the tints of the theme kit (`--palette-<name>-text`), which a theme holds at a contrast of 4.5:1 on its surface. A color written in a mark or in `color.range` takes over: a hexadecimal color, a CSS name or a custom property of the theme, `var(--accent)`.

## Chart

<!-- component: Chart -->

Also written `chart`.

````markdown
::Chart
---
alt: "Script weight by approach: HTMX 54 kB, Vue islands 115 kB."
marks:
  - { mark: barX, x: scripts, y: approach }
---
```csv
approach,scripts
HTMX,54
Vue islands,115
```
::
````

Attributes:

- `alt` (`string`, required): The text alternative of the chart: what it shows, with its values, read by a screen reader.
- `title` (`string`): Title above the chart.
- `subtitle` (`string`): Line under the title, such as the unit.
- `caption` (`string`): Text under the chart, such as the source of the data.
- `marks` (`ChartMark[]`, required): The marks, each `{ mark, …options }`: `barX`, `barY`, `dot`, `line`, `lineX`, `lineY`, `areaY`, `text`, `ruleX`, `ruleY`, `tickX`, `tickY` or `cell`, with channels that name fields of the data.
- `panels` (`ChartPanel[]`): One panel per entry `{ field, title?, subtitle? }`, side by side, each on its own scale; `$panel` in a mark names the field of the panel.
- `x` (`Record<string, unknown>`): Options of the horizontal scale: `label`, `domain`, `grid`, `axis`, `reverse`, `nice`, `zero`, `type`.
- `y` (`Record<string, unknown>`): Options of the vertical scale, as for `x`.
- `fx` (`Record<string, unknown>`): Options of the scale of the horizontal facets, as for `x`.
- `fy` (`Record<string, unknown>`): Options of the scale of the vertical facets, as for `x`.
- `color` (`Record<string, unknown>`): Options of the color scale: `domain`, `range`, `scheme`, `legend`, `type`; without them, the categories take the tints of the theme.
- `height` (`number`): Height of each panel, in pixels of the slide.
- `marginLeft` (`number`): Room left of the first panel, for long labels.
- `marginRight` (`number`): Room right of each panel.
- `marginTop` (`number`): Room above each panel.
- `marginBottom` (`number`): Room under each panel.
- `inset` (`number`): Room between the frame of a panel and its marks.

Content: A fenced code block in `csv`: the data, its first row naming the fields.

<!-- /component -->
