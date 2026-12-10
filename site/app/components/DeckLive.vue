<script setup lang="ts">
import type { PresentationData } from '@vignettes/nuxt/types'
import { deckMessages } from '@vignettes/core/render'
import { buildPresentationData } from '@vignettes/nuxt/presentation-data'

const props = defineProps<{
  source: string
  /** The slide the deck shows, counted from 0. */
  slide?: number
  /** Drawn as a part of a figure: square, without a border and without the button that enlarges it. */
  plain?: boolean
  /** The step the deck stands at, counted from 0, for a deck that is presented: a step shows the next point, or the next slide. */
  step?: number
  /** Kept out of what a screen reader reads: for a deck that moves on its own, beside a text that describes it. */
  silent?: boolean
}>()

const emit = defineEmits<{
  /** The slide the deck shows, counted from 0, the number of its slides and the number of its steps. */
  place: [slide: number, slides: number, steps: number]
}>()

// Several decks share a page: none of them writes the URL hash, each one reads
// the keyboard once clicked, and a narrow screen keeps the slide view, since
// reveal.js draws an embedded deck blank in its scroll view.
const EMBED_CONFIG = {
  hash: false,
  keyboardCondition: 'focused',
  scrollActivationWidth: null,
}

const presentation = useTemplateRef<{
  getInstance: () => { layout: () => void, next: () => void, prev: () => void, getIndices: () => { h: number }, getSlides: () => HTMLElement[] } | null | undefined
  slide: (h: number, v?: number) => void
  sync: () => void
}>('presentation')

function showSlide() {
  if (props.slide != null)
    presentation.value?.slide(props.slide)
}

// A presented deck moves as its speaker does, one step forward or back: reveal.js plays the transition of each step.
let stepped = 0
function showStep() {
  const deck = presentation.value?.getInstance()
  if (props.step == null || !deck)
    return
  if (props.step === 0)
    presentation.value?.slide(0)
  for (stepped = props.step === 0 ? 0 : stepped; stepped < props.step; stepped++)
    deck.next()
  for (; stepped > props.step; stepped--)
    deck.prev()
  const slides = deck.getSlides()
  const steps = slides.reduce((count, slide) => count + 1 + new Set([...slide.querySelectorAll<HTMLElement>('.fragment')].map(fragment => fragment.dataset.fragmentIndex)).size, 0)
  emit('place', deck.getIndices().h, slides.length, steps)
}

// Parsed in the browser, which highlights the code blocks of the deck itself.
// A source that fails to parse keeps the last render on screen.
const data = shallowRef<PresentationData>()

// A deck without a language reads that of the page, for its typography and the labels of its buttons.
const { locale } = useI18n()
const lang = computed(() => data.value?.metadata.lang ?? locale.value)
const messages = computed(() => deckMessages(lang.value))

onMounted(() => watch(() => props.source, async (source) => {
  try {
    data.value = await buildPresentationData(source)
  }
  catch {
    return
  }
  // reveal.js registers the added and removed slides, then opens the slide to show.
  await nextTick()
  presentation.value?.sync()
  showSlide()
  stepped = 0
  showStep()
}, { immediate: true }))

watch(() => props.slide, showSlide)
watch(() => props.step, showStep)

const config = computed(() => ({ ...data.value?.metadata.reveal, ...EMBED_CONFIG }))
const ratio = computed(() => `${config.value.width ?? 1280} / ${config.value.height ?? 720}`)

// On a phone the slide is a third of its size: the reader enlarges it to the
// whole screen, turned to landscape when the phone is held upright.
const expanded = ref(false)
const expandButton = useTemplateRef<{ $el: HTMLElement }>('expandButton')
const closeButton = useTemplateRef<{ $el: HTMLElement }>('closeButton')

watch(expanded, async (on) => {
  document.documentElement.style.overflow = on ? 'hidden' : ''
  // reveal.js scales the slides on a window resize, and the frame changed size without one.
  await nextTick()
  presentation.value?.getInstance()?.layout()
  ;(on ? closeButton : expandButton).value?.$el.focus()
})

function closeOnEscape(event: KeyboardEvent) {
  if (event.key === 'Escape')
    expanded.value = false
}

onMounted(() => window.addEventListener('keydown', closeOnEscape))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', closeOnEscape)
  document.documentElement.style.overflow = ''
})
</script>

<template>
  <div
    class="deck-live"
    :class="{ 'deck-live--plain': plain }"
    :aria-hidden="silent || undefined"
  >
    <div
      class="deck-live__frame"
      :class="{ 'deck-live__frame--expanded': expanded }"
      :style="{ aspectRatio: expanded ? undefined : ratio }"
    >
      <RevealPresentation
        v-if="data?.slides.length"
        ref="presentation"
        :theme="data.metadata.theme"
        :config="config"
        :lang="lang"
        :code="data.metadata.code"
        :controls="false"
        @ready="showStep"
      >
        <RevealSlides :presentation-data="data" />
      </RevealPresentation>
      <UButton
        v-if="expanded"
        ref="closeButton"
        class="deck-live__close"
        icon="i-lucide-x"
        color="neutral"
        variant="solid"
        :aria-label="messages.close"
        @click="expanded = false"
      />
    </div>
    <UButton
      v-if="data?.slides.length && !plain"
      ref="expandButton"
      class="deck-live__expand"
      icon="i-lucide-maximize-2"
      :label="messages.enlarge"
      color="neutral"
      variant="outline"
      size="sm"
      @click="expanded = true"
    />
  </div>
</template>

<style scoped>
.deck-live {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.5rem;
}

.deck-live__frame {
  --vignettes-deck-height: 100%;
  position: relative;
  width: 100%;
  overflow: hidden;
  border-radius: var(--ui-radius);
  border: 1px solid var(--ui-border);
}

.deck-live--plain .deck-live__frame {
  border: 0;
  border-radius: 0;
}

.deck-live__frame--expanded {
  position: fixed;
  inset: 0;
  z-index: 100;
  border: 0;
  border-radius: 0;
  background: var(--ui-bg);
}

/* Upright, the frame takes the screen turned by a quarter, so the slide is as
   wide as the screen is tall. */
@media (orientation: portrait) {
  .deck-live__frame--expanded {
    inset: auto;
    top: 0;
    left: 100vw;
    width: 100dvh;
    height: 100vw;
    transform: rotate(90deg);
    transform-origin: top left;
  }
}

.deck-live__close {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  z-index: 1;
}

@media (min-width: 640px) {
  .deck-live__expand {
    display: none;
  }
}
</style>
