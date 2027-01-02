<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  /**
   * Weight of the column in the row: `span="2"` beside `span="1"` gives two thirds and one third.
   * @fr Poids de la colonne dans la rangée : `span="2"` à côté de `span="1"` donne deux tiers et un tiers.
   */
  span?: number | string
  /**
   * Width of the column as a fraction of the row: `2/3`, `1/4`.
   * @fr Largeur de la colonne en fraction de la rangée : `2/3`, `1/4`.
   */
  ratio?: string
}

const props = defineProps<Props>()

defineSlots<{
  /**
   * The text of the column, in markdown.
   * @fr Le texte de la colonne, en markdown.
   */
  default?: () => unknown
}>()

const parsedSpan = computed(() => {
  if (props.span === undefined || props.span === null || props.span === '')
    return undefined
  const value = typeof props.span === 'number' ? props.span : Number.parseFloat(props.span)
  if (!Number.isFinite(value) || value <= 0)
    return undefined
  return value
})

const ratioBasis = computed(() => {
  if (!props.ratio)
    return undefined
  const match = props.ratio.trim().match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/)
  if (!match)
    return undefined
  const numerator = Number.parseFloat(match[1]!)
  const denominator = Number.parseFloat(match[2]!)
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || numerator <= 0 || denominator <= 0)
    return undefined
  // Whole columns of the grid: the fraction takes its share of the gutters too.
  return `calc((100% + var(--gutter)) * ${numerator / denominator} - var(--gutter))`
})

const columnStyle = computed(() => {
  const style: Record<string, string> = {}

  if (parsedSpan.value !== undefined)
    style['--column-grow'] = String(parsedSpan.value)

  if (ratioBasis.value) {
    style.flex = `0 0 ${ratioBasis.value}`
    style.maxWidth = ratioBasis.value
  }

  return style
})
</script>

<template>
  <div
    class="column"
    :style="columnStyle"
  >
    <slot />
  </div>
</template>
