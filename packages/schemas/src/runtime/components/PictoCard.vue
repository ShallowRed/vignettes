<script setup lang="ts">
import { useDeckImageUrl } from '@vignettes/nuxt/deck-image-url'
import { useThemeIcon } from '@vignettes/nuxt/theme-icon'
import { computed } from 'vue'
import { paletteVars } from '../palette.ts'

// The card shared by `::Step` (schemes) and `::Node` (diagrams): a pictogram
// or an icon, a number badge, a title and a caption.
interface Props {
  /** Pictogram path relative to /pictograms, e.g. `digital/coding`. */
  picto?: string
  /** Icon of a collection of the theme (`ri:server-line`), for a dense diagram where a pictogram is too much. */
  icon?: string
  title?: string
  n?: string | number
  /** Target state (dashed card), as opposed to what runs today. */
  planned?: boolean
  /** `row` sets the pictogram beside the text instead of above it. */
  orientation?: 'column' | 'row'
  /** Color of the icon and the title: a palette name of the theme, such as `green`, or a hexadecimal color or a color function, such as `#2a7f62`. */
  color?: string
}

const props = defineProps<Props>()

const imageUrl = useDeckImageUrl()
const pictoSrc = computed(() => (props.picto ? imageUrl(`/pictograms/${props.picto}.svg`) : undefined))
const iconName = useThemeIcon(() => props.icon)
const style = computed(() => paletteVars(props.color))
</script>

<template>
  <div
    class="picto-card"
    :class="{
      'picto-card--planned': planned,
      'picto-card--row': orientation === 'row',
      'picto-card--icon': !!iconName && !pictoSrc,
      'picto-card--colored': !!style,
    }"
    :style="style"
  >
    <span
      v-if="n !== undefined && n !== ''"
      class="picto-card__n"
    >{{ n }}</span>
    <img
      v-if="pictoSrc"
      class="picto-card__picto"
      :src="pictoSrc"
      alt=""
    >
    <Icon
      v-else-if="iconName"
      :name="iconName"
      class="picto-card__icon"
      mode="svg"
    />
    <div class="picto-card__body">
      <p
        v-if="title"
        class="picto-card__title"
      >
        {{ title }}
      </p>
      <div class="picto-card__text">
        <slot />
      </div>
    </div>
  </div>
</template>

<style scoped>
.picto-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5em;
  padding: 0.6667em;
  border-radius: var(--radius, 6px);
  text-align: center;
  transition: background 0.3s ease, box-shadow 0.3s ease;
}

.picto-card__body {
  display: flex;
  flex-direction: column;
  gap: inherit;
  min-width: 0;
  width: 100%;
}

.picto-card--planned {
  border: 2px dashed var(--accent);
}

/* Pictogram beside the text: the card keeps one line of title and stays short,
   which leaves the vertical room for the arrows and their labels. */
.picto-card--row {
  flex-direction: row;
  align-items: center;
  text-align: left;
  gap: 0.6667em;
  padding: 0.6667em;
}

.picto-card--row .picto-card__picto,
.picto-card--row .picto-card__icon {
  flex: 0 0 auto;
}

.picto-card--row .picto-card__body {
  gap: 0;
}

.picto-card--row .picto-card__n {
  position: static;
  flex: 0 0 auto;
}

.picto-card__n {
  position: absolute;
  top: 0.6667em;
  left: 0.6667em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--on-surface-accent);
  color: var(--on-contrast);
  font-size: 16px;
  line-height: 1;
  font-weight: 700;
}

.picto-card__picto {
  width: var(--scheme-picto, 6em);
  height: var(--scheme-picto, 6em);
  object-fit: contain;
}

/* An icon is a glyph, so it takes about a third of a pictogram's footprint. */
.picto-card__icon {
  width: calc(var(--scheme-picto, 6em) * 0.5);
  height: calc(var(--scheme-picto, 6em) * 0.5);
  color: var(--tone-text, var(--text-title));
}

.picto-card--row .picto-card__icon {
  width: calc(var(--scheme-picto, 6em) * 0.6);
  height: calc(var(--scheme-picto, 6em) * 0.6);
}

/* The theme aligns every paragraph of a slide to the left. */
.picto-card__title,
.picto-card__text :deep(p) {
  text-align: inherit;
}

.picto-card__title {
  margin: 0;
  font-weight: 700;
  line-height: var(--leading-small);
  color: var(--text-title);
}

.picto-card--colored .picto-card__title {
  color: var(--tone-text);
}

.picto-card__text {
  font-size: var(--schema-text, var(--text-small));
  line-height: var(--leading-small);
  color: var(--text-mention);
}

.picto-card__text:empty {
  display: none;
}

.picto-card__text :deep(p) {
  margin: 0;
  line-height: inherit;
}
</style>
