<script setup lang="ts">
// A component of one of the three extensions, in a slide that is already
// written: the gesture changes a few characters of its source, and the live
// slide follows each change. The screen of the story is the demonstration page
// of `public/storybook`, which the site serves at the address a Storybook gives
// a story: it plays by itself, and the visitor can use it.
const props = defineProps<{
  active: boolean
  /** The component the gesture edits. */
  kind: 'diagram' | 'chart' | 'screen'
}>()

const copy = useLandingCopy()
const example = computed(() => copy.value[props.kind])
const states = computed(() => editedBy(example.value))
/** The lines of source the view shows on a narrow screen, above the slide. */
const LINES = 7

// The Storybook of the screen is a folder of the site: its address follows the one the page is read at, known once the page is mounted.
const storybook = ref(LANDING_STORYBOOK)
/** The deck of the screen opens once that address is known: its frame loads the story once. */
const ready = ref(props.kind !== 'screen')
onMounted(() => {
  storybook.value = `${window.location.origin}/storybook`
  ready.value = true
})
/** What the author of the screen writes above the slide, to name the Storybook. */
const header = computed(() => props.kind === 'screen' ? landingStorybookHeader(storybook.value) : '')

const body = ref(states.value.at(-1)!)
const shown = ref(states.value.at(-1)!)
/** Where the caret stands in the body while the gesture edits it. */
const caret = ref<number>()
const source = computed(() => props.kind === 'screen' ? copy.value.screenDeck(storybook.value, shown.value) : copy.value.deck(shown.value))

function show() {
  body.value = shown.value = states.value.at(-1)!
  caret.value = undefined
}

// The demonstration of the screen plays while the page may move.
const { paused } = useLandingMotion()
const slide = useTemplateRef<HTMLElement>('slide')
function tellScreen() {
  const plays = props.kind === 'screen' && props.active && !paused.value
  slide.value?.querySelector('iframe')?.contentWindow?.postMessage({ vignettesDemo: plays ? 'play' : 'pause' }, window.location.origin)
}
watch([() => props.active, paused], tellScreen)

useGesture(() => props.active, {
  async run({ wait }) {
    body.value = shown.value = states.value[0]!
    caret.value = undefined
    await wait(props.kind === 'screen' ? 6000 : 2200)
    for (const [index, edit] of example.value.edits.entries()) {
      caret.value = editPlace(body.value, edit) + edit.erase.length
      await wait(900)
      for (let erased = 0; erased < edit.erase.length; erased++) {
        caret.value--
        body.value = body.value.slice(0, caret.value) + body.value.slice(caret.value + 1)
        await wait(70)
      }
      for (const character of edit.write) {
        body.value = body.value.slice(0, caret.value) + character + body.value.slice(caret.value)
        caret.value++
        await wait(45 + Math.random() * 60)
      }
      await wait(450)
      shown.value = states.value[index + 1]!
      await wait(props.kind === 'screen' ? 6000 : 2600)
    }
    await wait(2500)
  },
  still: show,
})
</script>

<template>
  <div class="gesture-pair">
    <LandingSource
      class="components__source"
      :text="header + body"
      :rows="LINES"
      :carets="caret == null ? [] : [{ at: header.length + caret }]"
      :focus="caret == null ? undefined : header.length + caret"
      aria-hidden="true"
    />
    <div
      ref="slide"
      @load.capture="tellScreen"
    >
      <DeckLive
        v-if="ready"
        class="gesture-deck"
        :source="source"
        plain
        :silent="kind !== 'screen'"
      />
    </div>
  </div>
</template>

<style scoped>
/* Above its slide, the source of a component is set smaller: its lines are long. */
@media (max-width: 1023px) {
  .components__source {
    --gesture-text: max(0.6875rem, 0.68em);
  }
}
</style>
