<script setup lang="ts">
// The text of a slide types itself and the live slide follows; the visitor who
// enters the field takes the text over.
const props = defineProps<{ active: boolean }>()

const copy = useLandingCopy()
const { t } = useI18n()
const text = ref(copy.value.texts.draft)
const taken = ref(false)
const top = ref(0)
// A heading alone makes a section slide, in other colors: while the gesture
// types, the slide waits for the first item of the list.
const source = useLandingSlide(() => (taken.value || /\n- \S/.test(text.value) ? text.value : ''))

function take() {
  if (taken.value)
    return
  taken.value = true
  text.value = copy.value.texts.draft
}

useGesture(() => props.active, {
  async run({ wait, type }) {
    text.value = ''
    await wait(500)
    await type(text, copy.value.texts.draft, 46)
    await wait(2600)
  },
  still: () => (text.value = copy.value.texts.draft),
}, taken)
</script>

<template>
  <div class="gesture-pair">
    <LandingSource
      class="write__source"
      :text="text"
      :rows="5"
      :carets="taken ? [] : undefined"
      :top="taken ? top : undefined"
    >
      <textarea
        v-model="text"
        class="write__text landing-focus"
        :aria-label="t('site.landing.slideText')"
        spellcheck="false"
        @focus="take"
        @scroll="top = ($event.target as HTMLTextAreaElement).scrollTop"
      />
    </LandingSource>
    <DeckLive
      class="gesture-deck"
      :source="source"
      plain
      silent
    />
  </div>
</template>

<style scoped>
/* The field wraps a long line at its start: the colored text under it does the same. */
.write__source {
  --source-hang: 0ch;
}

/* The field lies over the colored text and shows its caret alone. */
.write__text {
  display: block;
  width: 100%;
  height: 100%;
  overflow: hidden;
  resize: none;
  background: none;
  color: transparent;
  caret-color: var(--landing-ink);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
