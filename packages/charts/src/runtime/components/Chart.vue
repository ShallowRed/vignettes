<script setup lang="ts">
import type { ChartMark, ChartPanel } from '../spec.ts'
import { chartCodeBlock } from '../content.ts'
import ChartFigure from '../figure/ChartFigure.vue'

// The description comes as props, the data as the code block of the slot, read
// in the render so that it follows the text of the deck as the editor changes it.
const props = defineProps<{
  /**
   * The text alternative of the chart: what it shows, with its values, read by a screen reader.
   * @fr Texte alternatif du graphique : ce qu'il montre, avec ses valeurs, lu par un lecteur d'écran.
   */
  alt: string
  /**
   * Title above the chart.
   * @fr Titre au-dessus du graphique.
   */
  title?: string
  /**
   * Line under the title, such as the unit.
   * @fr Ligne sous le titre, comme l'unité.
   */
  subtitle?: string
  /**
   * Text under the chart, such as the source of the data.
   * @fr Texte sous le graphique, comme la source des données.
   */
  caption?: string
  /**
   * The marks, each `{ mark, …options }`: `barX`, `barY`, `dot`, `line`, `lineX`, `lineY`, `areaY`, `text`, `ruleX`, `ruleY`, `tickX`, `tickY` or `cell`, with channels that name fields of the data.
   * @fr Les marques, chacune `{ mark, …options }` : `barX`, `barY`, `dot`, `line`, `lineX`, `lineY`, `areaY`, `text`, `ruleX`, `ruleY`, `tickX`, `tickY` ou `cell`, avec des canaux qui nomment des champs des données.
   */
  marks: ChartMark[]
  /**
   * One panel per entry `{ field, title?, subtitle? }`, side by side, each on its own scale; `$panel` in a mark names the field of the panel.
   * @fr Un panneau par entrée `{ field, title?, subtitle? }`, côte à côte, chacun sur son échelle ; `$panel` dans une marque nomme le champ du panneau.
   */
  panels?: ChartPanel[]
  /**
   * Options of the horizontal scale: `label`, `domain`, `grid`, `axis`, `reverse`, `nice`, `zero`, `type`.
   * @fr Options de l'échelle horizontale : `label`, `domain`, `grid`, `axis`, `reverse`, `nice`, `zero`, `type`.
   */
  x?: Record<string, unknown>
  /**
   * Options of the vertical scale, as for `x`.
   * @fr Options de l'échelle verticale, comme pour `x`.
   */
  y?: Record<string, unknown>
  /**
   * Options of the scale of the horizontal facets, as for `x`.
   * @fr Options de l'échelle des facettes horizontales, comme pour `x`.
   */
  fx?: Record<string, unknown>
  /**
   * Options of the scale of the vertical facets, as for `x`.
   * @fr Options de l'échelle des facettes verticales, comme pour `x`.
   */
  fy?: Record<string, unknown>
  /**
   * Options of the color scale: `domain`, `range`, `scheme`, `legend`, `type`; without them, the categories take the tints of the theme.
   * @fr Options de l'échelle de couleur : `domain`, `range`, `scheme`, `legend`, `type` ; sans elles, les catégories prennent les teintes du thème.
   */
  color?: Record<string, unknown>
  /**
   * Height of each panel, in pixels of the slide, with the blank between its drawing, its titles and `caption`. It grows when the texts leave the marks less than half of it, and the legend of the colors adds its own height.
   * @fr Hauteur de chaque panneau, en pixels de diapositive, avec le blanc entre son dessin, ses titres et `caption`. Elle augmente quand les textes en laissent moins de la moitié aux marques, et la légende des couleurs s'y ajoute.
   */
  height?: number
  /**
   * Least room left of the first panel, which takes more when its texts need it.
   * @fr Place minimale à gauche du premier panneau, qui en prend davantage quand ses textes le demandent.
   */
  marginLeft?: number
  /**
   * Least room right of each panel, as for `marginLeft`.
   * @fr Place minimale à droite de chaque panneau, comme pour `marginLeft`.
   */
  marginRight?: number
  /**
   * Least room above each panel, as for `marginLeft`.
   * @fr Place minimale au-dessus de chaque panneau, comme pour `marginLeft`.
   */
  marginTop?: number
  /**
   * Least room under each panel, as for `marginLeft`.
   * @fr Place minimale sous chaque panneau, comme pour `marginLeft`.
   */
  marginBottom?: number
  /**
   * Room between the frame of a panel and its marks.
   * @fr Place entre le cadre d'un panneau et ses marques.
   */
  inset?: number
}>()

defineSlots<{
  /**
   * A fenced code block in `csv`: the data, its first row naming the fields.
   * @fr Un bloc de code `csv` : les données, dont la première ligne nomme les champs.
   */
  default?: () => unknown
}>()
</script>

<template>
  <ChartFigure
    :description="props"
    :block="chartCodeBlock($slots.default?.())"
  />
</template>
