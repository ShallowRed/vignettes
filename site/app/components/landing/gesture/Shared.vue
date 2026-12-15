<script setup lang="ts">
// A second person joins a text already written, and the two change it at once,
// each caret under its name, in the colors the editor gives its first two
// people. The live slide follows both.
const props = defineProps<{ active: boolean }>()

const copy = useLandingCopy()
const first = ref<string>(copy.value.shared.first)
const second = ref<string>(copy.value.shared.second)
const joined = ref(true)
const text = computed(() => copy.value.sharedText(first.value, second.value))
const carets = computed(() => [
  { at: copy.value.shared.start.length + first.value.length, name: 'Camille', color: STUDIO_PEER_COLORS[0], ink: STUDIO_PEER_INKS[0] },
  ...(joined.value ? [{ at: text.value.length, name: 'Sacha', color: STUDIO_PEER_COLORS[1], ink: STUDIO_PEER_INKS[1] }] : []),
])
const source = useLandingSlide(() => text.value)

useGesture(() => props.active, {
  async run({ wait, type }) {
    first.value = ''
    second.value = ''
    joined.value = false
    await wait(1400)
    joined.value = true
    await wait(900)
    await Promise.all([type(first, copy.value.shared.first, 110), type(second, copy.value.shared.second, 75)])
    await wait(2600)
  },
  still() {
    first.value = copy.value.shared.first
    second.value = copy.value.shared.second
    joined.value = true
  },
})
</script>

<template>
  <div class="gesture-pair">
    <LandingSource
      class="shared__source"
      :text="text"
      :rows="5"
      :carets="carets"
      aria-hidden="true"
    />
    <DeckLive
      class="gesture-deck"
      :source="source"
      plain
      silent
    />
  </div>
</template>

<style scoped>
/* The lines make room for the names over the carets. */
.shared__source {
  --source-leading: 2.2;
}

/* The names keep their size on a narrow screen. */
@media (max-width: 1023px) {
  .shared__source {
    --source-leading: 2.9;
  }
}

/* A caret of a person carries the name over it, on the color of the person. */
.shared__source :deep(.gesture-caret) {
  position: relative;
  animation: none;
}

.shared__source :deep(.gesture-caret)::after {
  content: attr(data-name);
  position: absolute;
  bottom: 100%;
  left: 0;
  padding: 0 0.4em;
  background: var(--caret);
  color: var(--caret-ink);
  font-family: var(--font-sans);
  font-size: max(0.6875rem, 0.6em);
  font-style: normal;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}
</style>
