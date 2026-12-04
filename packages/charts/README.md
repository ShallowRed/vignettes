# @vignettes/charts

Draws a chart on a slide with [Observable Plot](https://observablehq.com/plot/), from a description written in the YAML head of the block and CSV or TSV data written in its content. Each chart carries a text alternative and a data table that screen readers read.

```bash
pnpm add @vignettes/charts
```

```ts
export default defineNuxtConfig({
  modules: ['@vignettes/nuxt', '@vignettes/charts'],
})
```
