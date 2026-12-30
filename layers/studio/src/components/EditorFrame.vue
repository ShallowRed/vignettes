<script setup lang="ts">
import type { BarState } from '#shared/editor-frame/messages'
import { previewWidth } from '#shared/editor-frame/messages'
import { EMBED_SANDBOX } from '@vignettes/core/render'
import { useFileDrop } from '@vignettes/editor/file-drop'

/**
 * The frame of the editor and the bar of the preview above it. The bar opens
 * and publishes the deck with the session of the person, so the edit page draws
 * it at the place that the editor leaves empty, in the corner of the preview.
 */
const props = defineProps<{
  address: string
  /** The bar as the editor would draw it, null until the editor shows. */
  bar: BarState | null
  /** The editor is loading. */
  pending: boolean
  /** The share of the source pane that the browser keeps, in percent. */
  sourceShare: number
}>()

const emit = defineEmits<{
  toggleFollow: []
  barSize: [size: { width: number, height: number }]
}>()

defineSlots<{
  /** The commands of the bar. `settling` is true just after the bar has moved: a click may have been meant for what was there. */
  commands: (props: { slideHash: string, settling: boolean }) => unknown
}>()

const fragmentSteps = defineModel<boolean>('fragmentSteps', { required: true })

const { t } = useI18n()

// The frame sees the files dropped on it alone: the header and the bar refuse theirs.
useFileDrop()

const frame = useTemplateRef<HTMLIFrameElement>('frame')
const zone = useTemplateRef<HTMLElement>('zone')
const controls = useTemplateRef<HTMLElement>('controls')

const zoneWidth = ref(0)
const placeWidth = computed(() => props.bar && zoneWidth.value ? `${previewWidth(props.bar.width, zoneWidth.value)}px` : undefined)
const slideHash = computed(() => `#/${props.bar?.slide.h ?? 0}/${props.bar?.slide.v ?? 0}`)

const SETTLE_MS = 500
const settling = ref(true)
let settled: ReturnType<typeof setTimeout> | undefined
function settle() {
  settling.value = true
  clearTimeout(settled)
  settled = setTimeout(() => settling.value = false, SETTLE_MS)
}
watch([placeWidth, () => props.bar?.covered], settle)

let sizes: ResizeObserver | undefined
onMounted(() => {
  sizes = new ResizeObserver(() => {
    settle()
    zoneWidth.value = zone.value!.offsetWidth
    emit('barSize', { width: controls.value!.offsetWidth, height: controls.value!.offsetHeight })
  })
  sizes.observe(zone.value!)
  sizes.observe(controls.value!)
  document.addEventListener('fullscreenchange', settle)
})
onBeforeUnmount(() => {
  sizes?.disconnect()
  document.removeEventListener('fullscreenchange', settle)
  clearTimeout(settled)
})

defineExpose({ frame })
</script>

<template>
  <div
    ref="zone"
    class="relative flex-1 min-h-0 flex flex-col overflow-hidden"
  >
    <!-- Before the frame, so that the keyboard reaches the bar without going
         through the text, where Tab indents. -->
    <section
      class="editor-bar"
      :style="{ '--preview-width': placeWidth, '--first-width': `${100 - sourceShare}%` }"
      :aria-label="t('editor.preview.pane')"
    >
      <div
        ref="controls"
        class="editor-bar__controls"
        :class="{ 'editor-bar__controls--covered': bar?.covered }"
      >
        <PreviewControls
          :steps="bar?.steps ?? false"
          :fragment-steps="fragmentSteps"
          :follow="bar?.follow ?? true"
          :disabled="!bar"
          @toggle-steps="fragmentSteps = !fragmentSteps"
          @toggle-follow="emit('toggleFollow')"
        >
          <template #commands>
            <slot
              name="commands"
              :slide-hash="slideHash"
              :settling="settling || !bar"
            />
          </template>
        </PreviewControls>
      </div>
    </section>
    <iframe
      ref="frame"
      class="flex-1 min-h-0 w-full"
      :src="address"
      :sandbox="EMBED_SANDBOX"
      :title="t('editor.frame.title')"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture"
    />
    <DeckEditorPending
      v-if="pending"
      class="absolute inset-0"
      :source-width="sourceShare"
    />
  </div>
</template>

<style scoped>
/* The corner of the preview: the width of its pane, whose container query sizes
   the labels, and the margins of the band above the slide (`DeckEditor`). The
   list of the problems, beside the bar, keeps the pointer. */
.editor-bar {
  position: absolute;
  z-index: 20;
  top: 0;
  right: 0;
  width: var(--preview-width, var(--first-width));
  container-type: inline-size;
  pointer-events: none;
}

.editor-bar__controls {
  width: max-content;
  margin: 12px 12px 0 auto;
  pointer-events: auto;
}

.editor-bar__controls--covered {
  visibility: hidden;
}

/* Below the md width the panes stack. */
@media (width < 48rem) {
  .editor-bar {
    width: 100%;
  }
}
</style>
