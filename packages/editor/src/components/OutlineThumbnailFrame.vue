<script setup lang="ts">
import { deckComponentNamed } from '@vignettes/core/deck'
import { componentIcon } from '../config/editor-reference'

// Stands in a thumbnail for a web page or a story, which the thumbnail never
// loads: the icon that the menus give the component `name`, at one size on
// screen whatever the scale of the slide. Its colors are those of the theme of
// the deck, as for the rest of the slide. The icon is an SVG element, because
// `host-isolation.css` keeps the style sheet of the icons off a slide.
defineProps<{ name: string }>()
</script>

<template>
  <div class="outline-thumbnail-frame">
    <UIcon
      :name="componentIcon(deckComponentNamed(name))"
      mode="svg"
      class="outline-thumbnail-frame__icon"
    />
  </div>
</template>

<style scoped>
/* The box of the frame it replaces: a browser gives 150px to a frame whose
 * height is `auto`, or a percentage of a parent without a height. */
.outline-thumbnail-frame {
  position: relative;
  width: 100%;
  min-width: 100%;
  height: 100%;
  contain: size;
  contain-intrinsic-height: 150px;
  color: var(--on-surface-mention);
  background: color-mix(in srgb, var(--on-surface-mention) 8%, var(--surface));
}

.outline-thumbnail-frame__icon {
  position: absolute;
  inset: 0;
  width: calc(1rem / var(--thumbnail-scale));
  height: calc(1rem / var(--thumbnail-scale));
  max-width: 60%;
  max-height: 60%;
  margin: auto;
}
</style>
