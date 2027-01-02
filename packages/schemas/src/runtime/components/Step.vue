<script setup lang="ts">
import { inject } from 'vue'
import { SCHEME_ARROWS, SCHEME_FRAGMENTS, SCHEME_TILES } from '../injection-keys.ts'

// One card of a `:::Scheme`, preceded by an arrow after the first one.
interface Props {
  /**
   * Pictogram, as its path under `/pictograms` without the extension: `digital/coding`.
   * @symbol pictogram
   * @fr Pictogramme, par son chemin sous `/pictograms` sans l'extension : `digital/coding`.
   */
  picto?: string
  /**
   * Icon of a collection of the theme, such as `ri:server-line`, lighter than a pictogram.
   * @symbol icon
   * @fr Icône d'une collection du thème, comme `ri:server-line`, plus légère qu'un pictogramme.
   */
  icon?: string
  /**
   * Title of the step.
   * @fr Titre de l'étape.
   */
  title?: string
  /**
   * Number of the step, before its title.
   * @fr Numéro de l'étape, devant son titre.
   */
  n?: string | number
}

defineProps<Props>()

defineSlots<{
  /**
   * The caption, in markdown.
   * @fr La légende, en markdown.
   */
  default?: () => unknown
}>()

const asFragment = inject(SCHEME_FRAGMENTS, true)
const withArrow = inject(SCHEME_ARROWS, true)
const orientation = inject(SCHEME_TILES, 'column')
</script>

<template>
  <div
    class="scheme-step"
    :class="[orientation === 'row' ? 'scheme-step--row' : picto ? 'scheme-step--picto' : icon ? 'scheme-step--icon' : undefined, { fragment: asFragment }]"
  >
    <span
      v-if="withArrow"
      class="scheme-step__arrow"
      aria-hidden="true"
    >
      <svg viewBox="0 0 10 10">
        <path
          fill="currentColor"
          d="M0 0 L10 5 L0 10 Z"
        />
      </svg>
    </span>
    <PictoCard
      class="scheme-step__card"
      :picto="picto"
      :icon="icon"
      :title="title"
      :n="n"
      :orientation="orientation"
    >
      <slot />
    </PictoCard>
  </div>
</template>

<style scoped>
/* The cards stretch to the tallest one, so their tops and pictograms align. */
.scheme-step {
  position: relative;
  display: flex;
  align-items: stretch;
  flex: 1 1 0;
  min-width: 0;
}

.scheme-step:first-child .scheme-step__arrow {
  display: none;
}

/* In the gutter, at the middle of the pictogram, of the icon or of the title that
   opens the step, with the line and the head of the arrows of a diagram. */
.scheme-step__arrow {
  position: absolute;
  top: calc(var(--step-sign, var(--scheme-line)) / 2);
  right: calc(100% + 12px);
  left: calc(12px - var(--gutter));
  display: flex;
  align-items: center;
  transform: translateY(-50%);
  color: var(--accent);
}

.scheme-step--row .scheme-step__arrow {
  top: 50%;
}

.scheme-step--picto {
  --step-sign: calc(var(--scheme-picto) * 0.75);
}

.scheme-step--icon {
  --step-sign: calc(var(--scheme-picto) * 5 / 12);
}

/* Between two signs of one height, it starts from the first. */
:is(.scheme-step--picto + .scheme-step--picto, .scheme-step--icon + .scheme-step--icon) .scheme-step__arrow {
  left: calc(var(--step-sign) + 18px - 100% - var(--gutter));
}

.scheme-step__arrow::before {
  content: '';
  flex: 1;
  border-top: 2px solid;
}

.scheme-step__arrow svg {
  width: 12px;
  height: 12px;
}

.scheme-step__card {
  flex: 1 1 0;
  min-width: 0;
  gap: var(--scheme-gap);
  padding: 0;
}

/* The sign, the title and the caption stand on the left edge of the column. The
   file of a pictogram holds an empty margin of about an eighth around its drawing,
   and that of an icon a twelfth: the drawing takes its place without them. */
.scheme-step__card :deep(.picto-card__picto) {
  margin: calc(var(--scheme-picto) / -8);
}

.scheme-step__card :deep(.picto-card__icon) {
  margin: calc(var(--scheme-picto) / -24);
}

.scheme-step__card:not(.picto-card--row) {
  align-items: flex-start;
  text-align: left;
}

.scheme-step__card :deep(.picto-card__body) {
  gap: calc(var(--scheme-gap) / 2);
}

.scheme-step__card :deep(.picto-card__title) {
  line-height: var(--scheme-line);
}
</style>
