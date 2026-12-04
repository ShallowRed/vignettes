<script setup lang="ts">
import type { ChartDataError } from '../data.ts'
import type { ChartError } from '../messages.ts'
import type { PlannedPanel } from '../spec.ts'
import { deckLanguage } from '@vignettes/core/render'
import { DECK_METADATA } from '@vignettes/nuxt/injection-keys'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { readChartData } from '../data.ts'
import { chartErrorMessage } from '../messages.ts'
import { chartPlan, readChartSpec } from '../spec.ts'

const props = defineProps<{
  /** The props of `::Chart`, which `readChartSpec` reads as a description. */
  description: Record<string, unknown>
  /** The text of the CSV block of its content. */
  block?: string
}>()

const metadata = inject(DECK_METADATA, undefined)
const lang = computed(() => {
  const written = metadata?.value.lang
  return deckLanguage(typeof written === 'string' ? written : undefined)
})

const message = (error: ChartError) => chartErrorMessage(error, lang.value)

const description = computed(() => readChartSpec({ ...props.description }))
const data = computed(() => {
  return props.block !== undefined ? readChartData(props.block) : { error: { code: 'no-data' } as ChartDataError }
})
const plan = computed(() => 'spec' in description.value && 'data' in data.value ? chartPlan(description.value.spec, data.value.data) : undefined)
const drawFailed = ref(false)
// What the description or the data gets wrong; a failed drawing comes apart, so the next change draws again.
const contentError = computed<ChartError | undefined>(() => {
  if ('error' in description.value)
    return description.value.error
  if ('error' in data.value)
    return data.value.error
  return plan.value && 'error' in plan.value ? plan.value.error : undefined
})
const error = computed<ChartError | undefined>(() => contentError.value ?? (drawFailed.value ? { code: 'draw' } : undefined))
const spec = computed(() => 'spec' in description.value ? description.value.spec : undefined)
const panels = computed<PlannedPanel[]>(() => plan.value && 'panels' in plan.value ? plan.value.panels : [])
const table = computed(() => 'data' in data.value ? data.value.data : undefined)

const root = ref<HTMLElement | null>(null)
const panelsElement = ref<HTMLElement | null>(null)
// The width of each panel, which its column takes, so that a long title wraps.
const widths = ref<number[]>([])
const drawings = ref<HTMLElement[]>([])
// The print view waits for every `data-rendering` element to lose the attribute.
const rendering = ref(true)
let resizeObserver: ResizeObserver | undefined
let width = 0

async function draw() {
  try {
    drawFailed.value = false
    await nextTick()
    if (contentError.value || !panels.value.length || !root.value) {
      drawings.value.forEach(drawing => drawing.replaceChildren())
      return
    }
    const Plot = await import('@observablehq/plot')
    const number = new Intl.NumberFormat(lang.value)
    const style = getComputedStyle(root.value)
    const fontSize = Number.parseFloat(style.fontSize)
    const gap = panelsElement.value ? Number.parseFloat(getComputedStyle(panelsElement.value).columnGap) || 0 : 0
    // Each panel draws its marks on the same width; the first one also holds the labels on its left.
    const left = panels.value.length > 1 ? Number(panels.value[0]!.options.marginLeft ?? 0) : 0
    const plotWidth = (root.value.offsetWidth - left - gap * (panels.value.length - 1)) / panels.value.length
    widths.value = panels.value.map((_, index) => Math.max(1, plotWidth + (index === 0 ? left : 0)))
    panels.value.forEach((panel, index) => {
      const options: Record<string, unknown> = { ...panel.options }
      // The text of a slide is larger than the 10 pixels Plot sizes its margins and bands for.
      options.marginTop ??= fontSize
      options.marginBottom ??= fontSize * 2
      // Room for the values a text mark writes past the end of a bar.
      if (panel.marks.some(mark => mark.mark === 'text'))
        options.marginRight ??= fontSize * 2.5
      if (options.height === undefined && panel.categories?.scale === 'y')
        options.height = Number(options.marginTop) + Number(options.marginBottom) + panel.categories.count * fontSize * 1.8
      for (const scale of panel.numericScales)
        options[scale] = { ...options[scale] as object, tickFormat: (value: number) => number.format(value) }
      const rows = 'data' in data.value ? data.value.data.rows : []
      const marks = panel.marks.map(({ mark, options: markOptions, numericText }) => {
        const drawn = numericText ? { ...markOptions, text: (row: Record<string, unknown>) => typeof row[numericText] === 'number' ? number.format(row[numericText] as number) : '' } : markOptions
        return (Plot[mark] as (data: unknown, options: unknown) => unknown)(rows, drawn)
      })
      const svg = Plot.plot({
        ...options,
        width: widths.value[index],
        marks,
        style: { background: 'transparent', color: 'currentColor', fontFamily: 'inherit', fontSize: 'inherit', overflow: 'visible' },
      } as Parameters<typeof Plot.plot>[0])
      svg.setAttribute('aria-hidden', 'true')
      drawings.value[index]?.replaceChildren(svg)
    })
    drawFailed.value = false
  }
  catch (failure) {
    console.error('Chart drawing error:', failure)
    drawFailed.value = true
  }
  finally {
    rendering.value = false
  }
}

watch([plan, lang], draw)

onMounted(() => {
  draw()
  resizeObserver = new ResizeObserver(() => {
    if (root.value && root.value.offsetWidth !== width) {
      width = root.value.offsetWidth
      draw()
    }
  })
  if (root.value)
    resizeObserver.observe(root.value)
})

onBeforeUnmount(() => resizeObserver?.disconnect())
</script>

<template>
  <figure
    ref="root"
    class="chart"
    :aria-label="spec?.alt"
    :data-rendering="rendering || undefined"
  >
    <p
      v-if="spec?.title"
      class="chart-title"
    >
      {{ spec.title }}
    </p>
    <p
      v-if="spec?.subtitle"
      class="chart-subtitle"
    >
      {{ spec.subtitle }}
    </p>
    <p
      v-if="error"
      class="chart-error"
    >
      {{ message(error) }}
    </p>
    <div
      v-else
      ref="panelsElement"
      class="chart-panels"
      :style="{ gridTemplateColumns: widths.length === panels.length ? widths.map(width => `${width}px`).join(' ') : `repeat(${panels.length}, 1fr)` }"
      aria-hidden="true"
    >
      <div
        v-for="(panel, index) in panels"
        :key="index"
        class="chart-panel"
      >
        <p
          v-if="panel.title"
          class="chart-title"
        >
          {{ panel.title }}
        </p>
        <p
          v-if="panel.subtitle"
          class="chart-subtitle"
        >
          {{ panel.subtitle }}
        </p>
        <div
          :ref="element => { if (element) drawings[index] = element as HTMLElement }"
          class="chart-drawing"
        />
      </div>
    </div>
    <figcaption
      v-if="spec?.caption"
      class="chart-caption"
    >
      {{ spec.caption }}
    </figcaption>
    <table
      v-if="table"
      class="slide-media-description"
    >
      <caption>{{ spec?.title || spec?.alt }}</caption>
      <thead>
        <tr>
          <th
            v-for="field in table.fields"
            :key="field"
            scope="col"
          >
            {{ field }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(row, line) in table.written"
          :key="line"
        >
          <td
            v-for="(cell, column) in row"
            :key="column"
          >
            {{ cell }}
          </td>
        </tr>
      </tbody>
    </table>
  </figure>
</template>

<style scoped>
.chart {
  margin: 0;
}

/* The titles of the panels share a row, so their drawings start on one line. */
.chart-panels {
  display: grid;
  grid-template-rows: auto auto auto;
  column-gap: 2rem;
}

.chart-panel {
  display: grid;
  grid-row: span 3;
  grid-template-rows: subgrid;
}

.chart-title {
  margin: 0;
  font-weight: 700;
  color: var(--text-title);
}

.chart-subtitle,
.chart-caption {
  margin: 0;
  font-size: 0.8em;
  color: var(--text-mention);
}

.chart-panel > .chart-title {
  grid-row: 1;
}

.chart-panel > .chart-subtitle {
  grid-row: 2;
}

.chart-drawing {
  grid-row: 3;
}

.chart-drawing :deep(svg) {
  display: block;
  max-width: 100%;
  height: auto;
}

/* The panels take the widths the drawing computes from the width of the chart. */
.chart-panels .chart-drawing :deep(svg) {
  max-width: none;
}

/* With a legend, Plot returns a figure that holds the swatches and the drawing. */
.chart-drawing :deep(figure) {
  margin: 0;
}

.chart-drawing :deep(div[class*='-swatches']) {
  font-family: inherit;
  font-size: 0.8em;
}

.chart-error {
  margin: 0;
  color: var(--text-mention);
}
</style>
