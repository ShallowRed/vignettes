<script setup lang="ts">
// A deck is presented in the browser: each press of the arrow moves it one
// step, to the next point of a list, the next step of a schema or the next
// slide, with the transitions of reveal.js. The visitor takes the arrows over.
const props = defineProps<{ active: boolean }>()

const copy = useLandingCopy()
const { t } = useI18n()
const address = computed(() => `vignettes.page/slides/${copy.value.file}`)

const at = ref(0)
const hit = ref(0)
const taken = ref(false)
/** The slide on screen, the number of slides and the number of steps, once the deck is read. */
const place = ref({ slide: 0, slides: 0, steps: 0 })

function move(step: -1 | 1) {
  at.value = Math.max(0, Math.min(at.value + step, place.value.steps - 1))
}

function take(step: -1 | 1) {
  taken.value = true
  move(step)
}

useGesture(() => props.active, {
  async run({ wait }) {
    at.value = 0
    await wait(1800)
    while (at.value < place.value.steps - 1) {
      hit.value = 1
      move(1)
      await wait(180)
      hit.value = 0
      await wait(1150)
    }
    await wait(2600)
  },
  still: () => (at.value = 0),
}, taken)
</script>

<template>
  <div class="gesture-pair">
    <div class="present__hand">
      <div class="present__keys">
        <button
          class="gesture-key"
          type="button"
          :aria-label="t('site.landing.stepBack')"
          :disabled="at === 0"
          @click="take(-1)"
        >
          ←
        </button>
        <button
          class="gesture-key"
          :class="{ 'gesture-key--hit': hit === 1 }"
          type="button"
          :aria-label="t('site.landing.stepForward')"
          :disabled="at >= place.steps - 1"
          @click="take(1)"
        >
          →
        </button>
        <span
          v-if="place.slides"
          class="present__count"
          :aria-live="taken ? 'polite' : 'off'"
        ><span aria-hidden="true">{{ place.slide + 1 }} / {{ place.slides }}</span><span class="sr-only">{{ t('site.landing.slideOf', { slide: place.slide + 1, slides: place.slides }) }}</span></span>
      </div>
    </div>
    <div class="present__window">
      <p
        class="present__bar"
        aria-hidden="true"
      >
        <UIcon name="i-lucide-lock" />{{ address }}
      </p>
      <DeckLive
        class="gesture-deck"
        :source="copy.show"
        :step="at"
        plain
        silent
        @place="(slide, slides, steps) => (place = { slide, slides, steps })"
      />
    </div>
  </div>
</template>

<style scoped>
/* On a narrow screen the arrows stand under the deck, where a thumb reaches them. */
@media (max-width: 1023px) {
  .present__hand {
    display: contents;
  }

  .present__keys {
    order: 1;
  }
}

.present__bar {
  display: flex;
  align-items: center;
  gap: 0.7em;
  height: 2.6em;
  padding: 0 0.9em;
  color: var(--landing-dim);
  font-family: var(--font-mono);
  font-size: var(--gesture-text);
  white-space: nowrap;
  overflow: hidden;
}

.present__bar :deep(.iconify) {
  flex: none;
  color: var(--landing-dim);
}

.present__window {
  outline: 1px solid var(--landing-ink);
}

.present__keys {
  display: flex;
  align-items: center;
  gap: 0.4em;
}

.gesture-key {
  display: grid;
  place-items: center;
  width: 2.2em;
  height: 2.2em;
  border: 1px solid var(--landing-dim);
  color: var(--landing-ink);
  cursor: pointer;
  transition: transform 0.12s, background-color 0.12s;
}

@media (max-width: 1023px) {
  .gesture-key {
    width: var(--landing-target);
    height: var(--landing-target);
  }
}

.gesture-key:disabled {
  color: var(--landing-hair);
  border-color: var(--landing-hair);
  cursor: default;
}

.gesture-key--hit {
  background: var(--landing-accent);
  border-color: var(--landing-accent);
  color: var(--ui-bg);
  transform: translateY(2px);
}

.present__count {
  margin-left: 0.6em;
  font-family: var(--font-mono);
  font-size: 0.7em;
  color: var(--landing-dim);
}

@media (prefers-reduced-motion: reduce) {
  .gesture-key {
    transition: none;
  }
}
</style>
