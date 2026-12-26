<script setup lang="ts">
import type { PresentationData, PresentationMetadata, Slide } from '@vignettes/nuxt/types'
import { deckLanguage } from '@vignettes/core/render'
import { FRAME_STAND_IN, SLIDE_RENDER_FAILURES } from '@vignettes/nuxt/injection-keys'
import OutlineThumbnailFrame from './OutlineThumbnailFrame.vue'

// One slide of the deck drawn small, as the preview draws it, without Reveal:
// the slide sits in a `.reveal .slides` frame at the size of the deck, scaled
// down to the width of the thumbnail. Reveal paints the background of a slide
// on a layer that takes the classes of the slide, which a theme colors, and
// the image of its `data-background-*` attributes: the thumbnail does the same.
const props = defineProps<{
  /** The slide to draw; without it, or without metadata, the frame stays empty. */
  slide?: Slide
  metadata?: PresentationMetadata
  /** The size of a slide of the deck, in pixels. */
  size: { width: number, height: number }
  /** The slide holds the caret. */
  current?: boolean
}>()

const data = computed<PresentationData | undefined>(() => props.slide && props.metadata ? { metadata: props.metadata, slides: [props.slide] } : undefined)

provide(FRAME_STAND_IN, OutlineThumbnailFrame)
// The preview draws the same slide, and reports the components that fail.
provide(SLIDE_RENDER_FAILURES, () => {})

const frame = useTemplateRef<HTMLElement>('frame')
const width = ref(0)
const scale = computed(() => width.value / props.size.width)

const background = ref<{ classes: string, style: Record<string, string> }>({ classes: '', style: {} })

// The preview keeps the ids of its slides: the copies drop theirs, so that an
// anchor or Reveal finds the slide of the preview. A drawing marked
// `data-unique-ids` keeps its own, by which it calls its colors and its
// arrowheads.
function settle() {
  const root = frame.value
  if (!root)
    return
  root.querySelectorAll('[id]:not([data-unique-ids] *)').forEach(element => element.removeAttribute('id'))
  const section = root.querySelector<HTMLElement>('.slides section')
  const read = (name: string) => section?.getAttribute(`data-background-${name}`) ?? undefined
  const image = read('image')
  const color = read('color')
  const opacity = read('opacity')
  const next = {
    classes: section?.className ?? '',
    style: {
      ...(color ? { backgroundColor: color } : {}),
      ...(image ? { backgroundImage: `url("${image}")`, backgroundSize: read('size') ?? 'cover', backgroundPosition: read('position') ?? 'center', ...(opacity ? { opacity } : {}) } : {}),
    },
  }
  if (JSON.stringify(next) !== JSON.stringify(background.value))
    background.value = next
}

// The slide renders its content after the thumbnail mounts, and again at each
// change of its text: the copy is settled at each change of its tree.
const BACKGROUND_ATTRIBUTES = ['image', 'color', 'opacity', 'size', 'position'].map(name => `data-background-${name}`)
let resizeObserver: ResizeObserver | undefined
let treeObserver: MutationObserver | undefined
onMounted(() => {
  if (!frame.value)
    return
  resizeObserver = new ResizeObserver(([entry]) => width.value = entry!.contentRect.width)
  resizeObserver.observe(frame.value)
  treeObserver = new MutationObserver(settle)
  treeObserver.observe(frame.value, { childList: true, subtree: true, attributeFilter: ['id', 'class', ...BACKGROUND_ATTRIBUTES] })
  settle()
})
onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  treeObserver?.disconnect()
})
</script>

<template>
  <div
    ref="frame"
    class="outline-thumbnail rounded-sm bg-muted"
    :class="current ? 'ring-2 ring-primary' : 'ring-1 ring-default'"
    :style="{ aspectRatio: `${size.width} / ${size.height}` }"
    aria-hidden="true"
    inert
  >
    <div
      v-if="data"
      v-french-typography="deckLanguage(data.metadata.lang).startsWith('fr')"
      class="reveal reveal-viewport outline-thumbnail__deck"
      :lang="data.metadata.lang || undefined"
    >
      <div class="backgrounds outline-thumbnail__backgrounds">
        <div
          class="slide-background present"
          :class="background.classes"
        >
          <div
            class="slide-background-content"
            :style="background.style"
          />
        </div>
      </div>
      <div
        v-if="width"
        class="slides"
        :style="{ 'width': `${size.width}px`, 'height': `${size.height}px`, 'transform': `scale(${scale})`, '--thumbnail-scale': scale }"
      >
        <RevealSlides :presentation-data="data" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.outline-thumbnail {
  position: relative;
  width: 100%;
  overflow: hidden;
  contain: strict;
  pointer-events: none;
  user-select: none;
}

.outline-thumbnail__deck {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.outline-thumbnail__backgrounds,
.outline-thumbnail__backgrounds > div,
.outline-thumbnail__backgrounds > div > div {
  position: absolute;
  inset: 0;
  display: block;
  visibility: visible;
  opacity: 1;
  background-repeat: no-repeat;
}

.outline-thumbnail__deck :deep(.slides) {
  position: absolute;
  inset: 0 auto auto 0;
  margin: 0;
  transform-origin: 0 0;
}

/* Reveal shows its current slide; a thumbnail shows its one slide, every fragment in view. */
.outline-thumbnail__deck :deep(.slides > section) {
  display: block;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transform: none;
}

.outline-thumbnail__deck :deep(.fragment) {
  opacity: 1 !important;
  visibility: visible !important;
  transform: none !important;
}
</style>
