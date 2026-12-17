<script setup lang="ts">
import type { CommentImageFit } from '#shared/comments'
import type { Slide } from '@vignettes/nuxt/types'
import type { RevealApi } from 'reveal.js'
import type { PendingCommentAnchor, PlacedCommentThread } from '../composables/useDeckComments'
import { boxPointToImageRatio, imageRatioToBoxPoint } from '#shared/comments'
import { slideTitleAt } from '../composables/useDeckComments'
import { frameElementsIn, leafSectionIndices, sectionElementAt } from '../utils/reveal-comment-dom'

interface ProjectedPin {
  id: number
  pinNumber: number
  left: number
  top: number
  status: 'open' | 'resolved'
  selected: boolean
  label: string
}

interface LightboxTarget {
  frameIndex: number
  frameSrc: string
}

type RevealRuntimeApi = RevealApi & {
  isOverview?: () => boolean
  getViewportElement?: () => HTMLElement | null
  previewImage?: (url: string) => void
}

const props = defineProps<{
  reveal: RevealApi | null
  revealRoot: HTMLElement | null
  stageRoot: HTMLElement | null
  slides: Slide[]
  ownSlideSlug: (sectionIndex: number, vIndex?: number) => string | undefined
  visible: boolean
  pinning: boolean
  canComment: boolean
  pins: PlacedCommentThread[]
  selectedThreadId: number | null
  pendingAnchor: PendingCommentAnchor | null
  currentIndices: { h: number, v: number }
}>()

const emit = defineEmits<{
  selectThread: [threadId: number]
  pickAnchor: [anchor: PendingCommentAnchor]
  cancelPinning: []
  clippedChange: [ids: Set<number>]
  domLayoutChange: []
}>()

const { t } = useI18n()
const layerRef = useTemplateRef<HTMLElement>('layer')

const transitioning = ref(false)
const inOverview = ref(false)
const projectedPins = ref<ProjectedPin[]>([])
const pendingPin = ref<{ left: number, top: number } | null>(null)

const lightboxTarget = ref<LightboxTarget | null>(null)
const lightboxPins = ref<ProjectedPin[]>([])

let transitionFallbackTimer: ReturnType<typeof setTimeout> | undefined
let rafId: number | undefined

function clampRatio(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function frameFitOf(mediaEl: HTMLElement): CommentImageFit {
  return mediaEl.dataset.storyFrameFit === 'cover' ? 'cover' : 'contain'
}

function projectImagePin(
  mediaEl: HTMLElement,
  xRatio: number,
  yRatio: number,
  layerRect: DOMRect,
): { left: number, top: number, visible: boolean } | null {
  const img = mediaEl.querySelector<HTMLImageElement>('img')
  if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0)
    return null
  const boxRect = img.getBoundingClientRect()
  const point = imageRatioToBoxPoint(
    xRatio,
    yRatio,
    boxRect.width,
    boxRect.height,
    img.naturalWidth,
    img.naturalHeight,
    frameFitOf(mediaEl),
  )
  if (!point)
    return null
  return {
    left: (boxRect.left - layerRect.left) + point.left,
    top: (boxRect.top - layerRect.top) + point.top,
    visible: point.visible,
  }
}

function recomputeLightboxPins() {
  const target = lightboxTarget.value
  const overlayImg = props.revealRoot?.querySelector<HTMLImageElement>('.r-overlay img')
    ?? document.querySelector<HTMLImageElement>('.r-overlay img')
  if (!props.visible || !target || !overlayImg || !overlayImg.complete || overlayImg.naturalWidth <= 0 || overlayImg.naturalHeight <= 0) {
    lightboxPins.value = []
    return
  }
  const rect = overlayImg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) {
    lightboxPins.value = []
    return
  }
  const pins: ProjectedPin[] = []
  for (const item of props.pins) {
    const { thread, placement, pinNumber } = item
    if (pinNumber === null || placement.pinState !== 'exact' || thread.xRatio === null || thread.yRatio === null)
      continue
    if (thread.frameIndex === null || thread.frameSrc !== target.frameSrc)
      continue
    if (placement.matchedFrameIndex !== null && placement.matchedFrameIndex !== target.frameIndex)
      continue
    const projected = imageRatioToBoxPoint(
      thread.xRatio,
      thread.yRatio,
      rect.width,
      rect.height,
      overlayImg.naturalWidth,
      overlayImg.naturalHeight,
      'contain',
    )
    if (!projected || !projected.visible)
      continue
    pins.push({
      id: thread.id,
      pinNumber,
      left: rect.left + projected.left,
      top: rect.top + projected.top,
      status: thread.status,
      selected: thread.id === props.selectedThreadId,
      label: t('deck.comments.pinLabel', { number: pinNumber }),
    })
  }
  lightboxPins.value = pins
}

function recomputeNow() {
  const layerEl = layerRef.value
  if (!layerEl || !props.visible || transitioning.value || inOverview.value) {
    projectedPins.value = []
    pendingPin.value = null
    if (!props.visible)
      lightboxPins.value = []
    return
  }

  const section = sectionElementAt(props.revealRoot, props.currentIndices.h, props.currentIndices.v)
    ?? (props.reveal?.getCurrentSlide() as HTMLElement | null)
  if (!section) {
    projectedPins.value = []
    pendingPin.value = null
    return
  }

  const layerRect = layerEl.getBoundingClientRect()
  const sectionRect = section.getBoundingClientRect()
  const frames = frameElementsIn(section)
  const nextPins: ProjectedPin[] = []
  const nextClipped = new Set<number>()

  for (const item of props.pins) {
    const { thread, placement, pinNumber } = item
    if (pinNumber === null || placement.pinState !== 'exact' || thread.xRatio === null || thread.yRatio === null)
      continue

    if (thread.frameIndex !== null) {
      const frameEl = placement.matchedFrameIndex !== null ? frames[placement.matchedFrameIndex] : undefined
      if (!frameEl)
        continue
      const projected = projectImagePin(frameEl, thread.xRatio, thread.yRatio, layerRect)
      if (!projected)
        continue
      if (!projected.visible) {
        nextClipped.add(thread.id)
        continue
      }
      nextPins.push({
        id: thread.id,
        pinNumber,
        left: projected.left,
        top: projected.top,
        status: thread.status,
        selected: thread.id === props.selectedThreadId,
        label: t('deck.comments.pinLabel', { number: pinNumber }),
      })
      continue
    }

    if (sectionRect.width <= 0 || sectionRect.height <= 0)
      continue
    nextPins.push({
      id: thread.id,
      pinNumber,
      left: (sectionRect.left - layerRect.left) + thread.xRatio * sectionRect.width,
      top: (sectionRect.top - layerRect.top) + thread.yRatio * sectionRect.height,
      status: thread.status,
      selected: thread.id === props.selectedThreadId,
      label: t('deck.comments.pinLabel', { number: pinNumber }),
    })
  }

  projectedPins.value = nextPins
  emit('clippedChange', nextClipped)

  const pending = props.pendingAnchor
  if (
    pending
    && pending.slideIndexH === props.currentIndices.h
    && pending.slideIndexV === props.currentIndices.v
    && pending.xRatio !== null
    && pending.yRatio !== null
  ) {
    if (pending.frameIndex !== null) {
      const frameEl = frames[pending.frameIndex]
      const projected = frameEl ? projectImagePin(frameEl, pending.xRatio, pending.yRatio, layerRect) : null
      pendingPin.value = projected && projected.visible ? { left: projected.left, top: projected.top } : null
    }
    else if (sectionRect.width > 0 && sectionRect.height > 0) {
      pendingPin.value = {
        left: (sectionRect.left - layerRect.left) + pending.xRatio * sectionRect.width,
        top: (sectionRect.top - layerRect.top) + pending.yRatio * sectionRect.height,
      }
    }
    else {
      pendingPin.value = null
    }
  }
  else {
    pendingPin.value = null
  }

  recomputeLightboxPins()
}

function scheduleRecompute() {
  if (rafId !== undefined)
    cancelAnimationFrame(rafId)
  rafId = requestAnimationFrame(() => {
    rafId = undefined
    recomputeNow()
  })
}

function handleStageClickCapture(event: MouseEvent) {
  const target = event.target as Element | null
  if (!target)
    return
  if (target.closest('.deck-controls, .deck-comment-layer, .deck-comment-sidebar, .deck-comment-pin-banner, .reveal > .controls, .reveal > .progress'))
    return

  if (!props.pinning) {
    // Remember which StoryFrame image opened Reveal's lightbox so pins can project onto `.r-overlay img`.
    const frameEl = target.closest<HTMLElement>('.story-frame__media[data-story-frame-kind="image"][data-story-frame-src]')
    if (frameEl) {
      const section = frameEl.closest<HTMLElement>('section')
      if (section) {
        const frames = frameElementsIn(section)
        const frameIndex = frames.indexOf(frameEl)
        const frameSrc = frameEl.dataset.storyFrameSrc
        if (frameIndex >= 0 && frameSrc)
          lightboxTarget.value = { frameIndex, frameSrc }
      }
    }
    return
  }

  if (!props.canComment)
    return

  const clickedSection = target.closest<HTMLElement>('.reveal .slides section')
  const section = clickedSection && !clickedSection.querySelector(':scope > section')
    ? clickedSection
    : (props.reveal?.getCurrentSlide() as HTMLElement | null)
  if (!section)
    return

  const sectionRect = section.getBoundingClientRect()
  if (sectionRect.width <= 0 || sectionRect.height <= 0)
    return

  // Intercept before Reveal's `[data-preview-image]` lightbox and iframe activation handlers.
  event.preventDefault()
  event.stopPropagation()

  const indices = leafSectionIndices(props.revealRoot, section) ?? props.currentIndices
  const slideSlug = props.ownSlideSlug(indices.h, indices.v) ?? null
  const slideTitle = slideTitleAt(props.slides, indices.h, indices.v)

  const frameEl = target.closest<HTMLElement>('.story-frame__media[data-story-frame-kind][data-story-frame-src]')
  if (frameEl && section.contains(frameEl)) {
    const frames = frameElementsIn(section)
    const frameIndex = frames.indexOf(frameEl)
    const frameKind = frameEl.dataset.storyFrameKind
    const frameSrc = frameEl.dataset.storyFrameSrc ?? null
    const frameLabel = frameEl.dataset.storyFrameLabel?.trim() || null

    if (frameIndex >= 0 && frameKind === 'iframe' && frameSrc) {
      emit('pickAnchor', {
        slideIndexH: indices.h,
        slideIndexV: indices.v,
        slideSlug,
        slideTitle,
        frameIndex,
        frameKind: 'iframe',
        frameSrc,
        frameLabel,
        xRatio: null,
        yRatio: null,
      })
      return
    }

    if (frameIndex >= 0 && frameKind === 'image' && frameSrc) {
      const img = frameEl.querySelector<HTMLImageElement>('img')
      if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const imgRect = img.getBoundingClientRect()
        const ratio = boxPointToImageRatio(
          event.clientX - imgRect.left,
          event.clientY - imgRect.top,
          imgRect.width,
          imgRect.height,
          img.naturalWidth,
          img.naturalHeight,
          frameFitOf(frameEl),
        )
        if (ratio) {
          emit('pickAnchor', {
            slideIndexH: indices.h,
            slideIndexV: indices.v,
            slideSlug,
            slideTitle,
            frameIndex,
            frameKind: 'image',
            frameSrc,
            frameLabel,
            xRatio: ratio.xRatio,
            yRatio: ratio.yRatio,
          })
          return
        }
      }
    }
  }

  emit('pickAnchor', {
    slideIndexH: indices.h,
    slideIndexV: indices.v,
    slideSlug,
    slideTitle,
    frameIndex: null,
    frameKind: null,
    frameSrc: null,
    frameLabel: null,
    xRatio: clampRatio((event.clientX - sectionRect.left) / sectionRect.width),
    yRatio: clampRatio((event.clientY - sectionRect.top) / sectionRect.height),
  })
}

function handleEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !props.pinning)
    return
  event.preventDefault()
  event.stopPropagation()
  emit('cancelPinning')
}

function handleImageLoad(event: Event) {
  if ((event.target as Element | null)?.tagName === 'IMG')
    scheduleRecompute()
}

function openFrameLightbox(frameIndex: number) {
  const section = sectionElementAt(props.revealRoot, props.currentIndices.h, props.currentIndices.v)
    ?? (props.reveal?.getCurrentSlide() as HTMLElement | null)
  if (!section)
    return
  const frameEl = frameElementsIn(section)[frameIndex]
  if (!frameEl || frameEl.dataset.storyFrameKind !== 'image')
    return
  const frameSrc = frameEl.dataset.storyFrameSrc
  if (frameSrc)
    lightboxTarget.value = { frameIndex, frameSrc }
  const img = frameEl.querySelector<HTMLImageElement>('img')
  const runtime = props.reveal as RevealRuntimeApi | null
  const previewSrc = img?.currentSrc || img?.getAttribute('src')
  if (runtime?.previewImage && previewSrc) {
    runtime.previewImage(previewSrc)
  }
  else {
    const trigger = frameEl.querySelector<HTMLElement>('[data-preview-image]') ?? img
    trigger?.click()
  }
  props.revealRoot?.querySelector<HTMLElement>('.r-overlay .r-overlay-close')?.focus()
  scheduleRecompute()
}

defineExpose({ recompute: scheduleRecompute, openFrameLightbox })

// Bind Reveal events, scrollView scrolling, resize observation and lightbox MutationObserver.
let resizeObserver: ResizeObserver | null = null
let overlayObserver: MutationObserver | null = null
let scrollViewport: HTMLElement | null = null

function onSlideChanged() {
  const isScroll = props.reveal?.isScrollView?.() ?? false
  const configTransition = props.reveal?.getConfig?.().transition
  if (isScroll || configTransition === 'none') {
    transitioning.value = false
    scheduleRecompute()
    return
  }
  transitioning.value = true
  clearTimeout(transitionFallbackTimer)
  // Fallback when reduced motion or same-slide updates skip slidetransitionend.
  transitionFallbackTimer = setTimeout(() => {
    transitioning.value = false
    scheduleRecompute()
  }, 450)
}

function onSlideTransitionEnd() {
  clearTimeout(transitionFallbackTimer)
  transitioning.value = false
  scheduleRecompute()
}

function onOverviewShown() {
  inOverview.value = true
  projectedPins.value = []
  pendingPin.value = null
}

function onOverviewHidden() {
  inOverview.value = false
  scheduleRecompute()
}

function onRevealResize() {
  emit('domLayoutChange')
  scheduleRecompute()
}

function onScroll() {
  scheduleRecompute()
}

watch(() => props.reveal, (instance, previous) => {
  if (previous) {
    previous.off('slidechanged', onSlideChanged)
    previous.off('slidetransitionend', onSlideTransitionEnd)
    previous.off('overviewshown', onOverviewShown)
    previous.off('overviewhidden', onOverviewHidden)
    previous.off('resize', onRevealResize)
  }
  scrollViewport?.removeEventListener('scroll', onScroll)
  scrollViewport = null

  if (instance) {
    instance.on('slidechanged', onSlideChanged)
    instance.on('slidetransitionend', onSlideTransitionEnd)
    instance.on('overviewshown', onOverviewShown)
    instance.on('overviewhidden', onOverviewHidden)
    instance.on('resize', onRevealResize)
    const runtime = instance as RevealRuntimeApi
    inOverview.value = runtime.isOverview?.() ?? false
    const viewport = runtime.getViewportElement?.()
    if (viewport) {
      scrollViewport = viewport
      viewport.addEventListener('scroll', onScroll, { passive: true })
    }
    scheduleRecompute()
  }
}, { immediate: true })

watch(() => props.stageRoot, (stage, previous) => {
  previous?.removeEventListener('click', handleStageClickCapture, true)
  previous?.removeEventListener('load', handleImageLoad, true)
  resizeObserver?.disconnect()
  if (stage) {
    stage.addEventListener('click', handleStageClickCapture, true)
    stage.addEventListener('load', handleImageLoad, true)
    resizeObserver = new ResizeObserver(scheduleRecompute)
    resizeObserver.observe(stage)
    scheduleRecompute()
  }
}, { immediate: true })

watch(
  [() => props.visible, () => props.pins, () => props.selectedThreadId, () => props.pendingAnchor, () => props.currentIndices],
  scheduleRecompute,
  { deep: true },
)

watch(() => props.revealRoot, (root) => {
  overlayObserver?.disconnect()
  overlayObserver = null
  if (!root)
    return
  overlayObserver = new MutationObserver(() => {
    if (!root.querySelector('.r-overlay')) {
      lightboxTarget.value = null
      lightboxPins.value = []
    }
    else {
      scheduleRecompute()
    }
  })
  overlayObserver.observe(root, { childList: true, subtree: true })
}, { immediate: true })

onMounted(() => {
  window.addEventListener('keydown', handleEscape, true)
  window.addEventListener('resize', scheduleRecompute, { passive: true })
})

onBeforeUnmount(() => {
  clearTimeout(transitionFallbackTimer)
  if (rafId !== undefined)
    cancelAnimationFrame(rafId)
  window.removeEventListener('keydown', handleEscape, true)
  window.removeEventListener('resize', scheduleRecompute)
  props.stageRoot?.removeEventListener('click', handleStageClickCapture, true)
  props.stageRoot?.removeEventListener('load', handleImageLoad, true)
  scrollViewport?.removeEventListener('scroll', onScroll)
  resizeObserver?.disconnect()
  overlayObserver?.disconnect()
  if (props.reveal) {
    props.reveal.off('slidechanged', onSlideChanged)
    props.reveal.off('slidetransitionend', onSlideTransitionEnd)
    props.reveal.off('overviewshown', onOverviewShown)
    props.reveal.off('overviewhidden', onOverviewHidden)
    props.reveal.off('resize', onRevealResize)
  }
})
</script>

<template>
  <div
    ref="layer"
    class="deck-comment-layer print:hidden"
    :class="{ 'is-pinning': pinning }"
  >
    <div
      v-if="pinning"
      class="tailwind-app deck-comment-pin-banner pointer-events-auto absolute top-3 left-1/2 z-40 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2.5 rounded-lg border border-default bg-default/95 px-3 py-1.5 text-sm text-default shadow-md backdrop-blur-sm"
      role="status"
    >
      <UIcon
        name="i-lucide-map-pin"
        class="size-4 shrink-0 text-primary"
      />
      <span>{{ t('deck.comments.pinModeHint') }}</span>
      <UButton
        size="xs"
        color="neutral"
        variant="ghost"
        @click="emit('cancelPinning')"
      >
        {{ t('common.actions.cancel') }}
      </UButton>
    </div>

    <button
      v-for="pin in projectedPins"
      :key="pin.id"
      type="button"
      class="deck-comment-pin"
      :class="{
        'is-resolved': pin.status === 'resolved',
        'is-selected': pin.selected,
      }"
      :style="{ transform: `translate(${pin.left}px, ${pin.top}px) translate(-50%, -100%)` }"
      :aria-label="pin.label"
      :aria-pressed="pin.selected"
      :data-comment-pin="pin.id"
      @click.stop="emit('selectThread', pin.id)"
    >
      <span class="deck-comment-pin__head">
        <span class="deck-comment-pin__label">{{ pin.pinNumber }}</span>
      </span>
    </button>

    <span
      v-if="pendingPin"
      class="deck-comment-pin deck-comment-pin--pending"
      :style="{ transform: `translate(${pendingPin.left}px, ${pendingPin.top}px) translate(-50%, -100%)` }"
      aria-hidden="true"
    >
      <span class="deck-comment-pin__head">
        <span class="deck-comment-pin__label">+</span>
      </span>
    </span>
  </div>

  <Teleport to="body">
    <div
      v-if="lightboxPins.length"
      class="deck-comment-lightbox-layer print:hidden"
    >
      <button
        v-for="pin in lightboxPins"
        :key="`lb-${pin.id}`"
        type="button"
        class="deck-comment-pin"
        :class="{
          'is-resolved': pin.status === 'resolved',
          'is-selected': pin.selected,
        }"
        :style="{ transform: `translate(${pin.left}px, ${pin.top}px) translate(-50%, -100%)` }"
        :aria-label="pin.label"
        :data-comment-lightbox-pin="pin.id"
        @click.stop="emit('selectThread', pin.id)"
      >
        <span class="deck-comment-pin__head">
          <span class="deck-comment-pin__label">{{ pin.pinNumber }}</span>
        </span>
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.deck-comment-layer {
  position: absolute;
  inset: 0;
  z-index: 30;
  pointer-events: none;
  overflow: hidden;
}

.deck-comment-lightbox-layer {
  position: fixed;
  inset: 0;
  z-index: 1005;
  pointer-events: none;
}

.deck-comment-pin {
  position: absolute;
  top: 0;
  left: 0;
  box-sizing: border-box;
  display: inline-flex;
  align-items: flex-end;
  justify-content: center;
  padding: 0 0 5px;
  pointer-events: auto;
  cursor: pointer;
  background: transparent;
  border: 0;
  outline: none;
}

.deck-comment-pin__head {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  font: 600 12px/1 system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  color: #fff;
  background: var(--ui-primary, #2563eb);
  border: 2px solid #fff;
  border-radius: 50% 50% 50% 3px;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.28);
  transform: rotate(-45deg);
  transition: background-color 140ms ease, box-shadow 140ms ease, opacity 140ms ease;
}

.deck-comment-pin__label {
  display: inline-block;
  transform: rotate(45deg);
}

.deck-comment-pin:hover .deck-comment-pin__head,
.deck-comment-pin:focus-visible .deck-comment-pin__head {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ui-primary, #2563eb) 35%, transparent), 0 4px 12px rgba(15, 23, 42, 0.32);
}

.deck-comment-pin.is-resolved .deck-comment-pin__head {
  background: #64748b;
  opacity: 0.78;
}

.deck-comment-pin.is-selected {
  z-index: 2;
}

.deck-comment-pin.is-selected .deck-comment-pin__head {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ui-primary, #2563eb) 45%, transparent), 0 4px 14px rgba(15, 23, 42, 0.36);
  opacity: 1;
}

.deck-comment-pin--pending {
  pointer-events: none;
}

.deck-comment-pin--pending .deck-comment-pin__head {
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ui-primary, #2563eb) 28%, transparent), 0 4px 12px rgba(15, 23, 42, 0.3);
}
</style>
