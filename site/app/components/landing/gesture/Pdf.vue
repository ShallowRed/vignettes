<script setup lang="ts">
import { deckMessages } from '@vignettes/core/render'

// The command that exports the deck is pressed: the slides gather into a pile
// of pages, and the file of the PDF appears. The visitor presses it again.
const props = defineProps<{ active: boolean }>()

const copy = useLandingCopy()
const pages = computed(() => [copy.value.slides.title, copy.value.slides.list, copy.value.slides.welcome, copy.value.slides.form])
const TURNS = [-7, 4, -2, 0]
const messages = computed(() => deckMessages(copy.value.locale))
const piled = ref(true)
const pressed = ref(false)
const taken = ref(false)

let timer: ReturnType<typeof setTimeout> | undefined
function take() {
  taken.value = true
  piled.value = false
  clearTimeout(timer)
  timer = setTimeout(() => (piled.value = true), 700)
}
onBeforeUnmount(() => clearTimeout(timer))

useGesture(() => props.active, {
  async run({ wait }) {
    piled.value = false
    await wait(1500)
    pressed.value = true
    await wait(160)
    pressed.value = false
    piled.value = true
    await wait(3200)
  },
  still: () => (piled.value = true),
}, taken)
</script>

<template>
  <div class="gesture-pair">
    <div>
      <button
        class="pdf__button landing-focus"
        :class="{ 'pdf__button--pressed': pressed }"
        type="button"
        @click="take"
      >
        <UIcon name="i-lucide-printer" />{{ messages.print }}
      </button>
      <p
        class="pdf__file"
        :class="{ 'pdf__file--shown': piled }"
      >
        <UIcon name="i-lucide-file-text" />{{ copy.file }}.pdf <em>{{ pages.length }} pages</em>
      </p>
    </div>
    <div
      class="pdf__pages"
      :class="{ 'pdf__pages--piled': piled }"
      aria-hidden="true"
    >
      <img
        v-for="(page, index) in pages"
        :key="page.src"
        :src="page.src"
        :style="{ '--x': index % 2, '--y': Math.floor(index / 2), '--turn': `${TURNS[index]}deg` }"
        alt=""
        width="1920"
        height="1080"
      >
    </div>
  </div>
</template>

<style scoped>
.pdf__button {
  display: inline-flex;
  align-items: center;
  gap: 0.6em;
  min-height: var(--landing-target);
  padding: 0.55em 1.1em;
  border: 1px solid var(--landing-dim);
  font-size: max(0.875rem, 0.62em);
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.12s;
}

.pdf__button--pressed {
  transform: scale(0.95);
}

.pdf__pages {
  position: relative;
  aspect-ratio: 16 / 9.4;
}

.pdf__pages img {
  position: absolute;
  top: 0;
  left: 0;
  width: 48.5%;
  height: auto;
  outline: 1px solid var(--landing-ink);
  transform: translate(calc(var(--x) * 106.2%), calc(var(--y) * 110%));
  transition: transform 0.7s cubic-bezier(0.5, 0, 0.2, 1);
}

.pdf__pages--piled img {
  transform: translate(53%, 48%) rotate(var(--turn));
}

.pdf__file {
  display: flex;
  align-items: center;
  gap: 0.6em;
  width: fit-content;
  margin-top: 1.1em;
  padding: 0.5em 0.9em;
  border: 1px solid var(--landing-accent);
  font-family: var(--font-mono);
  font-size: var(--gesture-text);
  opacity: 0;
  transform: translateY(0.4em);
  transition: opacity 0.3s 0.5s, transform 0.3s 0.5s;
}

.pdf__file--shown {
  opacity: 1;
  transform: none;
}

.pdf__file em {
  font-style: normal;
  color: var(--landing-dim);
}

@media (prefers-reduced-motion: reduce) {
  .pdf__pages img,
  .pdf__button,
  .pdf__file {
    transition: none;
  }
}
</style>
