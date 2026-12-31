<script setup lang="ts">
import { useDeckImageUrl } from '@vignettes/nuxt/deck-image-url'
import { useThemeIcon } from '@vignettes/nuxt/theme-icon'
import { computed, inject, onMounted } from 'vue'
import { DIAGRAM } from '../injection-keys.ts'
import { paletteVars } from '../palette.ts'

// A named region of a `:::Diagram` grid: the machine, or the party, that the
// cards inside it run on. Drawn behind the cards, so edges crossing it read as
// data leaving one machine for another.
interface Props {
  /**
   * Grid cell the region starts at, `col,row` (1-based).
   * @fr Case de la grille où commence la zone, `colonne,rangée` en partant de 1.
   */
  at?: string
  /**
   * Cells spanned as `cols,rows`.
   * @fr Cases occupées, `colonnes,rangées`.
   */
  span?: string
  /**
   * Name of the region.
   * @fr Nom de la zone.
   */
  title?: string
  /**
   * Pictogram, as its path under `/pictograms` without the extension: `digital/coding`.
   * @symbol pictogram
   * @fr Pictogramme, par son chemin sous `/pictograms` sans l'extension : `digital/coding`.
   */
  picto?: string
  /**
   * Icon of a collection of the theme, such as `ri:server-line`, lighter than a pictogram on a dense diagram.
   * @symbol icon
   * @fr Icône d'une collection du thème, comme `ri:server-line`, plus légère qu'un pictogramme dans un diagramme chargé.
   */
  icon?: string
  /**
   * `subject` tints the region the slide is about; `neutral` is the default.
   * @fr `subject` teinte la zone dont parle la diapositive ; `neutral` par défaut.
   */
  tone?: 'neutral' | 'subject'
  /**
   * Color of the title, the surface and the outline of the region: a palette name of the theme, such as `green`, or a hexadecimal color or a color function, such as `#2a7f62`.
   * @fr Couleur du titre, du fond et du contour de la zone : un nom de la palette du thème, comme `green`, ou une couleur hexadécimale ou une fonction de couleur, comme `#2a7f62`.
   */
  color?: string
  /**
   * Where the title sits: on the top border like a legend, or as a header band inside.
   * @fr Place du titre : sur la bordure du haut comme une légende, ou dans un bandeau en tête de la zone.
   */
  label?: 'legend' | 'header'
}

const props = defineProps<Props>()

const cells = computed(() => {
  const [col = 0, row = 0] = (props.at ?? '').split(',').map(v => Number.parseInt(v.trim(), 10) || 0)
  const [cols = 1, rows = 1] = (props.span ?? '').split(',').map(v => Number.parseInt(v.trim(), 10) || 1)
  return { col, row, cols, rows }
})

const registry = inject(DIAGRAM, null)
onMounted(() => registry?.registerArea({ ...cells.value, title: props.title ? (props.label === 'header' ? 'band' : 'border') : undefined }))

const imageUrl = useDeckImageUrl()
const pictoSrc = computed(() => (props.picto ? imageUrl(`/pictograms/${props.picto}.svg`) : undefined))
const iconName = useThemeIcon(() => props.icon)

const tint = computed(() => paletteVars(props.color))

const style = computed(() => {
  const s: Record<string, string> = { ...tint.value }
  const { col, row, cols, rows } = cells.value
  if (col)
    s.gridColumn = `${col} / span ${cols}`
  if (row)
    s.gridRow = `${row} / span ${rows}`
  return s
})
</script>

<template>
  <div
    class="diagram-area"
    :class="[
      `diagram-area--${tone ?? 'neutral'}`,
      `diagram-area--${label ?? 'legend'}`,
      { 'diagram-area--colored': !!tint },
    ]"
    :style="style"
  >
    <p
      v-if="title"
      class="diagram-area__label"
    >
      <img
        v-if="pictoSrc"
        class="diagram-area__picto"
        :src="pictoSrc"
        alt=""
      >
      <Icon
        v-else-if="iconName"
        :name="iconName"
        class="diagram-area__icon"
        mode="svg"
      />
      {{ title }}
    </p>
  </div>
</template>

<style scoped>
/* The region sits on the same cells as the cards it holds, pushed out by half a
   line, and behind them so the arrows stay readable; the diagram keeps this room
   on its sides. The grid centres its items, so the region has to claim its
   cells' full size. */
.diagram-area {
  --tone-bg: rgb(255 255 255 / 45%);
  --tone-main: color-mix(in srgb, var(--text-mention) 40%, var(--surface));
  --tone-text: var(--on-surface-default);
  --text-default: var(--on-surface-default);
  position: relative;
  align-self: stretch;
  justify-self: stretch;
  margin: calc(-1 * var(--diagram-area-inset));
  border: 1px dashed var(--tone-main);
  border-radius: var(--radius, 6px);
  pointer-events: none;
}

.diagram-area--header,
.diagram-area--subject,
.diagram-area--colored {
  background: var(--tone-bg);
  border-style: solid;
}

.diagram-area--subject {
  --tone-bg: color-mix(in srgb, var(--accent-soft) 45%, transparent);
  --tone-main: var(--accent-line);
}

/* A title on the border has a line between it and the cards. */
.diagram-area:has(> .diagram-area__label) {
  margin-top: calc(-2 * var(--diagram-area-inset));
}

/* The label interrupts the top border, the way a fieldset legend does. The
   region itself stays under the cards; its label rides above them, since a
   card in the first row of the region would otherwise cover it. */
.diagram-area__label {
  position: absolute;
  z-index: 2;
  top: 0;
  left: calc(var(--diagram-area-inset) - 0.3333em);
  transform: translateY(-50%);
  display: flex;
  gap: 0.3333em;
  align-items: center;
  margin: 0;
  padding: 0 0.3333em;
  background: var(--surface);
  color: var(--tone-text);
  font-size: var(--schema-text);
  line-height: var(--leading-small);
  font-weight: 700;
  white-space: nowrap;
  text-shadow: none;
}

/* On a tinted region, the title covers the border alone. */
:is(.diagram-area--subject, .diagram-area--colored) > .diagram-area__label {
  background: linear-gradient(var(--surface) calc(50% + 1px), transparent 0);
}

/* A header band: the region reaches up to hold its title above the cards, on
   the left edge of the cards. */
.diagram-area--header:has(> .diagram-area__label) {
  margin-top: calc(-1 * var(--diagram-area-header));
}

.diagram-area--header .diagram-area__label {
  top: var(--diagram-area-inset);
  left: var(--diagram-area-inset);
  transform: none;
  padding: 0;
  background: none;
}

.diagram-area__picto {
  flex: 0 0 auto;
  width: 1.2em;
  height: 1.2em;
  object-fit: contain;
}

.diagram-area__icon {
  flex: 0 0 auto;
  width: 1.1em;
  height: 1.1em;
  color: var(--tone-text);
}
</style>
