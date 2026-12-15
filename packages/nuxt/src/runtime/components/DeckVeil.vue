<script setup lang="ts">
/**
 * The plain surface over a deck until it can be shown, with three panels that
 * fill one after the other. `RevealPresentation` draws it over its slides, and a
 * page that reads its deck in the browser draws it until the presentation mounts.
 * The slot takes the place of the label, which is read out and not shown.
 */
defineProps<{
  label: string
  lifted?: boolean
  /** The veil of the print view covers the window: paging makes the deck as tall as its pages. */
  print?: boolean
}>()
</script>

<template>
  <div
    class="deck-veil"
    :class="{ 'deck-veil--lifted': lifted, 'deck-veil--print': print }"
    role="status"
  >
    <span
      class="deck-veil__mark"
      aria-hidden="true"
    ><i /><i /><i /></span>
    <slot>
      <span class="deck-veil__label">{{ label }}</span>
    </slot>
  </div>
</template>

<style scoped>
.deck-veil {
  position: absolute;
  inset: 0;
  z-index: 60;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 2rem;
  text-align: center;
  background: var(--surface, #fff);
  transition: opacity 150ms ease, visibility 0s linear 150ms;
}

/* Reveal hides the page while it pages. */
.deck-veil--print {
  position: fixed;
  visibility: visible;
}

.deck-veil--lifted {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

/* Three panels that fill one after the other, shown only after a second so a
   fast load shows a plain surface; a host that has waited already sets
   `--deck-veil-delay`. */
.deck-veil__mark {
  display: grid;
  grid-template-columns: 14fr 8fr 6fr;
  gap: 4px;
  width: 64px;
  height: 36px;
  opacity: 0;
  animation: deck-veil-appear 200ms ease var(--deck-veil-delay, 1s) forwards;
}

/* Until the theme stylesheet applies, --accent is unset: the fallback repeats
   the default accent of theme-kit. */
.deck-veil__mark i {
  background: var(--accent, #1c4fd8);
  opacity: 0.18;
  animation: deck-veil-fill 1200ms ease-in-out infinite;
}

.deck-veil__mark i:nth-child(2) {
  animation-delay: 200ms;
}

.deck-veil__mark i:nth-child(3) {
  animation-delay: 400ms;
}

.deck-veil--lifted .deck-veil__mark i {
  animation-play-state: paused;
}

/* Read out, not shown. */
.deck-veil__label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@keyframes deck-veil-fill {
  30%,
  60% {
    opacity: 1;
  }
}

@keyframes deck-veil-appear {
  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .deck-veil {
    transition: none;
  }

  .deck-veil__mark {
    animation: deck-veil-appear 0s linear var(--deck-veil-delay, 1s) forwards;
  }

  .deck-veil__mark i {
    opacity: 1;
    animation: none;
  }
}

@media print {
  .deck-veil {
    display: none !important;
  }
}
</style>
