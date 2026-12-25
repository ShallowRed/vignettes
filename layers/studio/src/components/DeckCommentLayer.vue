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
  movable: boolean
  label: string
}

interface DragState {
  threadId: number
  pointerId: number
  startClientX: number
  startClientY: number
  originLeft: number
  originTop: number
  currentLeft: number
  currentTop: number
  moved: boolean
}

interface SlideChangedEvent {
  currentSlide?: HTMLElement
  indexh?: number
  indexv?: number
}

interface LightboxTarget {
  section: HTMLElement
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
  /** The thread whose pin the placement mode moves. */
  movingThreadId: number | null
  /** The thread whose place shows on the slide while the sidebar leaves a narrow window. */
  shownThread: PlacedCommentThread | null
  sidebarShown: boolean
  canComment: boolean
  pins: PlacedCommentThread[]
  selectedThreadId: number | null
  pendingAnchor: PendingCommentAnchor | null
  currentIndices: { h: number, v: number }
}>()

const emit = defineEmits<{
  selectThread: [threadId: number]
  pickAnchor: [anchor: PendingCommentAnchor]
  movePin: [threadId: number, anchor: PendingCommentAnchor]
  draggingChange: [dragging: boolean]
  startPinning: []
  openSidebar: []
  commentSlide: []
  cancelPinning: []
  clippedChange: [ids: Set<number>]
  domLayoutChange: []
  /** The slide the comments are about: that of an enlarged capture, then the current one once its lightbox closes. */
  slideShown: [indices: { h: number, v: number }]
}>()

const { t } = useI18n()
const layerRef = useTemplateRef<HTMLElement>('layer')
const bannerRef = useTemplateRef<HTMLElement>('banner')
const DRAG_THRESHOLD_PX = 5
const ARROW_STEP_PX = 8
const ARROW_LONG_STEP_PX = 40
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

const transitioning = ref(false)
const inOverview = ref(false)
const projectedPins = ref<ProjectedPin[]>([])
const pendingPin = ref<{ left: number, top: number } | null>(null)
const activeDrag = ref<DragState | null>(null)
// The way the arrow keys moved the pin the placement mode moves, until Enter leaves it there.
const arrowOffset = ref({ x: 0, y: 0 })

const lightboxTarget = ref<LightboxTarget | null>(null)
const lightboxPins = ref<ProjectedPin[]>([])
const lightboxPendingPin = ref<{ left: number, top: number } | null>(null)

let transitionToken = 0
let rafId: number | undefined
let observedSection: HTMLElement | null = null
let dragButtonEl: HTMLElement | null = null
let suppressNextClickThreadId: number | null = null

function nextFrame(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => resolve()))
}

function runningFiniteAnimations(targets: Element[]): Animation[] {
  const seen = new Set<Element>()
  const animations: Animation[] = []
  for (const target of targets) {
    if (seen.has(target) || typeof target.getAnimations !== 'function')
      continue
    seen.add(target)
    for (const anim of target.getAnimations()) {
      if (anim.playState !== 'running')
        continue
      const endTime = anim.effect?.getComputedTiming().endTime
      if (typeof endTime === 'number' && Number.isFinite(endTime))
        animations.push(anim)
    }
  }
  return animations
}

function clampRatio(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function frameFitOf(mediaEl: HTMLElement): CommentImageFit {
  return mediaEl.dataset.storyFrameFit === 'cover' ? 'cover' : 'contain'
}

// Reveal draws the image of its lightbox at most at its natural size.
const LIGHTBOX_FIT: CommentImageFit = 'scale-down'

function lightboxElement(): HTMLElement | null {
  return props.revealRoot?.querySelector<HTMLElement>('.r-overlay') ?? null
}

function projectImagePin(
  mediaEl: HTMLElement,
  xRatio: number,
  yRatio: number,
  layerRect: DOMRect,
): { left: number, top: number, visible: boolean, nearest: { left: number, top: number } } | null {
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
  const place = (left: number, top: number) => ({
    left: (boxRect.left - layerRect.left) + left,
    top: (boxRect.top - layerRect.top) + top,
  })
  const inside = (value: number, size: number) => Math.min(size - 1, Math.max(1, value))
  return {
    ...place(point.left, point.top),
    visible: point.visible,
    nearest: place(inside(point.left, boxRect.width), inside(point.top, boxRect.height)),
  }
}

function recomputeLightboxPins() {
  lightboxPins.value = []
  lightboxPendingPin.value = null
  const target = lightboxTarget.value
  const overlayImg = lightboxElement()?.querySelector<HTMLImageElement>('img')
  if (!props.visible || !target || !overlayImg || !overlayImg.complete || overlayImg.naturalWidth <= 0 || overlayImg.naturalHeight <= 0)
    return
  const rect = overlayImg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0)
    return
  const project = (xRatio: number, yRatio: number) => {
    const point = imageRatioToBoxPoint(xRatio, yRatio, rect.width, rect.height, overlayImg.naturalWidth, overlayImg.naturalHeight, LIGHTBOX_FIT)
    return point?.visible ? { left: rect.left + point.left, top: rect.top + point.top } : null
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
    const projected = project(thread.xRatio, thread.yRatio)
    if (!projected)
      continue
    pins.push({
      id: thread.id,
      pinNumber,
      left: projected.left,
      top: projected.top,
      status: thread.status,
      selected: thread.id === props.selectedThreadId,
      movable: false,
      label: t('deck.comments.pinLabel', { number: pinNumber }),
    })
  }
  lightboxPins.value = pins

  const pending = props.pendingAnchor
  if (pending && pending.frameIndex === target.frameIndex && pending.frameSrc === target.frameSrc && pending.xRatio !== null && pending.yRatio !== null)
    lightboxPendingPin.value = project(pending.xRatio, pending.yRatio)
}

function recomputeNow() {
  recomputeLightboxPins()
  const layerEl = layerRef.value
  // The lightbox covers the slide, so the pins of the slide stay hidden under it.
  if (!layerEl || !props.visible || transitioning.value || inOverview.value || lightboxElement()) {
    projectedPins.value = []
    pendingPin.value = null
    return
  }

  const section = sectionElementAt(props.revealRoot, props.currentIndices.h, props.currentIndices.v)
    ?? (props.reveal?.getCurrentSlide() as HTMLElement | null)
  if (!section) {
    projectedPins.value = []
    pendingPin.value = null
    return
  }
  syncObservedSection(section)

  const layerRect = layerEl.getBoundingClientRect()
  const sectionRect = section.getBoundingClientRect()
  const frames = frameElementsIn(section)
  const nextPins: ProjectedPin[] = []
  const nextClipped = new Set<number>()

  for (const item of props.pins) {
    const { thread, placement, pinNumber } = item
    if (pinNumber === null || placement.pinState !== 'exact' || thread.xRatio === null || thread.yRatio === null)
      continue
    const movable = props.canComment && thread.canResolve

    if (thread.frameIndex !== null) {
      const frameEl = placement.matchedFrameIndex !== null ? frames[placement.matchedFrameIndex] : undefined
      if (!frameEl)
        continue
      const projected = projectImagePin(frameEl, thread.xRatio, thread.yRatio, layerRect)
      if (!projected)
        continue
      if (!projected.visible) {
        nextClipped.add(thread.id)
        if (thread.id !== props.movingThreadId)
          continue
      }
      // A pin the crop hides moves from the nearest point its frame shows.
      const { left, top } = projected.visible ? projected : projected.nearest
      nextPins.push({
        id: thread.id,
        pinNumber,
        left,
        top,
        status: thread.status,
        selected: thread.id === props.selectedThreadId,
        movable,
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
      movable,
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
}

function scheduleRecompute() {
  if (rafId !== undefined)
    cancelAnimationFrame(rafId)
  rafId = requestAnimationFrame(() => {
    rafId = undefined
    recomputeNow()
  })
}

function resolveAnchorAtPoint(
  clientX: number,
  clientY: number,
  target: Element | null,
  options: { allowIframe: boolean, requireInsideSection: boolean },
): PendingCommentAnchor | null {
  const lightbox = target?.closest<HTMLElement>('.r-overlay')
  const enlarged = lightboxTarget.value
  const clickedSection = lightbox ? enlarged?.section : target?.closest<HTMLElement>('.reveal .slides section')
  const section = clickedSection && !clickedSection.querySelector(':scope > section')
    ? clickedSection
    : (sectionElementAt(props.revealRoot, props.currentIndices.h, props.currentIndices.v)
      ?? (props.reveal?.getCurrentSlide() as HTMLElement | null))
  if (!section)
    return null

  const sectionRect = section.getBoundingClientRect()
  if (sectionRect.width <= 0 || sectionRect.height <= 0)
    return null
  if (
    options.requireInsideSection
    && (clientX < sectionRect.left || clientX > sectionRect.right || clientY < sectionRect.top || clientY > sectionRect.bottom)
  ) {
    return null
  }

  const indices = leafSectionIndices(props.revealRoot, section) ?? props.currentIndices
  const slideSlug = props.ownSlideSlug(indices.h, indices.v) ?? null
  const slideTitle = slideTitleAt(props.slides, indices.h, indices.v)

  const frameEl = lightbox
    ? enlarged && frameElementsIn(section)[enlarged.frameIndex]
    : target?.closest<HTMLElement>('.story-frame__media[data-story-frame-kind][data-story-frame-src]')
  if (frameEl && section.contains(frameEl)) {
    const frames = frameElementsIn(section)
    const frameIndex = frames.indexOf(frameEl)
    const frameKind = frameEl.dataset.storyFrameKind
    const frameSrc = frameEl.dataset.storyFrameSrc ?? null
    const frameLabel = frameEl.dataset.storyFrameLabel?.trim() || null

    if (frameIndex >= 0 && frameKind === 'iframe' && frameSrc) {
      if (!options.allowIframe)
        return null
      return {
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
      }
    }

    if (frameIndex >= 0 && frameKind === 'image' && frameSrc) {
      const img = (lightbox ?? frameEl).querySelector<HTMLImageElement>('img')
      if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const imgRect = img.getBoundingClientRect()
        const ratio = boxPointToImageRatio(
          clientX - imgRect.left,
          clientY - imgRect.top,
          imgRect.width,
          imgRect.height,
          img.naturalWidth,
          img.naturalHeight,
          lightbox ? LIGHTBOX_FIT : frameFitOf(frameEl),
        )
        if (ratio) {
          return {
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
          }
        }
      }
    }
  }

  // Around the image of the lightbox, the slide is out of sight.
  if (lightbox)
    return null

  return {
    slideIndexH: indices.h,
    slideIndexV: indices.v,
    slideSlug,
    slideTitle,
    frameIndex: null,
    frameKind: null,
    frameSrc: null,
    frameLabel: null,
    xRatio: clampRatio((clientX - sectionRect.left) / sectionRect.width),
    yRatio: clampRatio((clientY - sectionRect.top) / sectionRect.height),
  }
}

function handleStageClickCapture(event: MouseEvent) {
  const target = event.target as Element | null
  if (!target)
    return
  if (target.closest('.deck-controls, .deck-comment-layer, .deck-comment-lightbox-layer, .deck-comment-sidebar, .deck-comment-pin-banner, .reveal > .controls, .reveal > .progress'))
    return

  if (!props.pinning) {
    if (target.closest('.r-overlay'))
      return
    lightboxTarget.value = null
    // Remember which StoryFrame image opened Reveal's lightbox so pins can project onto `.r-overlay img`.
    const frameEl = target.closest('[data-preview-image]')?.closest<HTMLElement>('.story-frame__media[data-story-frame-kind="image"][data-story-frame-src]')
    const section = frameEl?.closest<HTMLElement>('section')
    const frameSrc = frameEl?.dataset.storyFrameSrc
    if (frameEl && section && frameSrc) {
      lightboxTarget.value = { section, frameIndex: frameElementsIn(section).indexOf(frameEl), frameSrc }
      // In the scroll view, the capture may belong to another slide than the current one.
      const indices = leafSectionIndices(props.revealRoot, section)
      if (indices)
        emit('slideShown', indices)
    }
    return
  }

  if (!props.canComment)
    return

  const moving = props.movingThreadId !== null
  const anchor = resolveAnchorAtPoint(event.clientX, event.clientY, target, {
    allowIframe: !moving,
    requireInsideSection: moving,
  })
  if (!anchor) {
    // A click beside the enlarged image keeps the lightbox open, which its own button closes.
    if (moving || (target.closest('.r-overlay') && !target.closest('.r-overlay-close')))
      event.stopPropagation()
    return
  }

  // Intercept before Reveal's `[data-preview-image]` lightbox and iframe activation handlers.
  event.preventDefault()
  event.stopPropagation()
  emit('pickAnchor', anchor)
}

function pinStyle(pin: ProjectedPin) {
  const drag = activeDrag.value
  const offset = props.movingThreadId === pin.id ? arrowOffset.value : { x: 0, y: 0 }
  const left = drag && drag.threadId === pin.id && drag.moved ? drag.currentLeft : pin.left + offset.x
  const top = drag && drag.threadId === pin.id && drag.moved ? drag.currentTop : pin.top + offset.y
  return { transform: `translate(${left}px, ${top}px) translate(-50%, -100%)` }
}

function detachDragListeners() {
  window.removeEventListener('pointermove', onDragPointerMove)
  window.removeEventListener('pointerup', onDragPointerUp)
  window.removeEventListener('pointercancel', onDragPointerCancel)
}

function cancelDrag() {
  const drag = activeDrag.value
  const buttonEl = dragButtonEl
  dragButtonEl = null
  if (!drag)
    return
  detachDragListeners()
  try {
    if (buttonEl?.hasPointerCapture?.(drag.pointerId))
      buttonEl.releasePointerCapture(drag.pointerId)
  }
  catch {
    // Pointer capture can already be released when the element unmounts.
  }
  const wasMoved = drag.moved
  activeDrag.value = null
  if (wasMoved)
    emit('draggingChange', false)
}

function onDragPointerMove(event: PointerEvent) {
  const drag = activeDrag.value
  if (!drag || event.pointerId !== drag.pointerId)
    return
  const dx = event.clientX - drag.startClientX
  const dy = event.clientY - drag.startClientY
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX)
      return
    drag.moved = true
    emit('draggingChange', true)
    try {
      dragButtonEl?.setPointerCapture?.(event.pointerId)
    }
    catch {
      // Synthetic pointer events in tests do not register active pointer IDs.
    }
  }
  drag.currentLeft = drag.originLeft + dx
  drag.currentTop = drag.originTop + dy
}

function dropTargetAt(clientX: number, clientY: number): Element | null {
  const elements = document.elementsFromPoint(clientX, clientY)
  for (const el of elements) {
    if (el.closest('.deck-comment-layer, .deck-comment-pin, .deck-comment-pin-banner, .deck-comment-sidebar, .deck-controls'))
      continue
    return el
  }
  return null
}

function onDragPointerUp(event: PointerEvent) {
  const drag = activeDrag.value
  if (!drag || event.pointerId !== drag.pointerId)
    return
  const buttonEl = dragButtonEl
  dragButtonEl = null
  detachDragListeners()
  try {
    if (buttonEl?.hasPointerCapture?.(drag.pointerId))
      buttonEl.releasePointerCapture(drag.pointerId)
  }
  catch {
    // Ignore already released capture.
  }

  activeDrag.value = null
  if (!drag.moved)
    return

  suppressNextClickThreadId = drag.threadId
  requestAnimationFrame(() => {
    if (suppressNextClickThreadId === drag.threadId)
      suppressNextClickThreadId = null
  })
  emit('draggingChange', false)
  // Project from the pin tip (origin + delta), not the pointer grab point on the pin head.
  dropPin(drag.threadId, drag.currentLeft, drag.currentTop)
}

/** Moves a pin to the point of the layer its tip shows, or leaves it in place outside the slide. */
function dropPin(threadId: number, left: number, top: number) {
  const layerRect = layerRef.value?.getBoundingClientRect()
  if (layerRect) {
    const tipClientX = layerRect.left + left
    const tipClientY = layerRect.top + top
    const anchor = resolveAnchorAtPoint(tipClientX, tipClientY, dropTargetAt(tipClientX, tipClientY), {
      allowIframe: false,
      requireInsideSection: true,
    })
    if (anchor)
      emit('movePin', threadId, anchor)
  }
  scheduleRecompute()
}

function onDragPointerCancel(event: PointerEvent) {
  if (activeDrag.value?.pointerId === event.pointerId)
    cancelDrag()
}

function onPinPointerDown(event: PointerEvent, pin: ProjectedPin) {
  if (!pin.movable || props.pinning)
    return
  if (event.pointerType === 'mouse' && event.button !== 0)
    return
  // Prevent native drag/selection gestures that fire pointercancel on the first move.
  event.preventDefault()
  cancelDrag()
  dragButtonEl = event.currentTarget as HTMLElement
  activeDrag.value = {
    threadId: pin.id,
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    originLeft: pin.left,
    originTop: pin.top,
    currentLeft: pin.left,
    currentTop: pin.top,
    moved: false,
  }
  window.addEventListener('pointermove', onDragPointerMove)
  window.addEventListener('pointerup', onDragPointerUp)
  window.addEventListener('pointercancel', onDragPointerCancel)
}

function onPinClick(pinId: number) {
  if (suppressNextClickThreadId === pinId) {
    suppressNextClickThreadId = null
    return
  }
  emit('selectThread', pinId)
}

/**
 * Moves the pin of the placement mode with the arrow keys, and leaves it in place
 * with Enter. A form and a menu keep their keys, and a command its Enter.
 */
function moveWithKeys(event: KeyboardEvent) {
  const arrow = ARROWS[event.key]
  const target = event.target as Element
  const kept = arrow ? 'textarea, [role="menu"]' : `a, button:not([data-comment-pin="${props.movingThreadId}"]), textarea, [role="menu"]`
  if ((!arrow && event.key !== 'Enter') || target.closest?.(kept))
    return
  const pin = projectedPins.value.find(({ id }) => id === props.movingThreadId)
  // On another slide, the arrow keys lead back to the one of the pin.
  if (!pin && !transitioning.value)
    return
  event.preventDefault()
  event.stopPropagation()
  if (!pin)
    return
  if (!arrow) {
    const { x, y } = arrowOffset.value
    if (x || y)
      dropPin(pin.id, pin.left + x, pin.top + y)
    else
      emit('cancelPinning')
    return
  }
  const step = event.shiftKey ? ARROW_LONG_STEP_PX : ARROW_STEP_PX
  const slide = observedSection!.getBoundingClientRect()
  const layer = layerRef.value!.getBoundingClientRect()
  const offset = (tip: number, moved: number, start: number, size: number) => Math.min(start + size - 1, Math.max(start + 1, tip + moved)) - tip
  arrowOffset.value = {
    x: offset(pin.left, arrowOffset.value.x + arrow[0] * step, slide.left - layer.left, slide.width),
    y: offset(pin.top, arrowOffset.value.y + arrow[1] * step, slide.top - layer.top, slide.height),
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (props.movingThreadId !== null)
    moveWithKeys(event)
  if (event.key !== 'Escape')
    return
  if (activeDrag.value?.moved) {
    event.preventDefault()
    event.stopPropagation()
    cancelDrag()
    return
  }
  if (!props.pinning)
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
    lightboxTarget.value = { section, frameIndex, frameSrc }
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

// A new pin goes on a capture the lightbox enlarges, or on the slide: any other lightbox closes.
// A pin moves on the slide.
watch([() => props.pinning, () => props.movingThreadId], ([pinning, moving]) => {
  arrowOffset.value = { x: 0, y: 0 }
  if (moving !== null)
    nextTick(() => bannerRef.value?.focus({ preventScroll: true }))
  if (pinning && (!lightboxTarget.value || moving !== null))
    lightboxElement()?.querySelector<HTMLElement>('.r-overlay-close')?.click()
})

defineExpose({ recompute: scheduleRecompute, openFrameLightbox })

// Bind Reveal events, scrollView scrolling, resize observation and lightbox MutationObserver.
let resizeObserver: ResizeObserver | null = null
let overlayObserver: MutationObserver | null = null
let scrollViewport: HTMLElement | null = null

function syncObservedSection(section: HTMLElement | null) {
  if (!resizeObserver || observedSection === section)
    return
  if (observedSection)
    resizeObserver.unobserve(observedSection)
  observedSection = section
  if (observedSection)
    resizeObserver.observe(observedSection)
}

async function waitForSlideSettle(token: number, slideEl: HTMLElement | null) {
  // Wait two frames so the browser commits the incoming slide's classes, starts CSS transitions,
  // and lets Reveal's post-slidechanged auto-animate hook run.
  await nextFrame()
  if (token !== transitionToken)
    return
  await nextFrame()
  if (token !== transitionToken)
    return

  const section = slideEl
    ?? sectionElementAt(props.revealRoot, props.currentIndices.h, props.currentIndices.v)
    ?? (props.reveal?.getCurrentSlide() as HTMLElement | null)
  const targets: Element[] = []
  if (section) {
    targets.push(section)
    const parent = section.parentElement
    if (parent?.tagName === 'SECTION')
      targets.push(parent)
    const slidesContainer = section.closest('.slides')
    if (slidesContainer)
      targets.push(slidesContainer)
    targets.push(...section.querySelectorAll('[data-auto-animate-target]'))
  }

  for (let pass = 0; pass < 4; pass++) {
    const running = runningFiniteAnimations(targets)
    if (running.length === 0)
      break
    await Promise.allSettled(running.map(anim => anim.finished))
    if (token !== transitionToken)
      return
  }

  await nextFrame()
  if (token !== transitionToken)
    return

  transitioning.value = false
  syncObservedSection(section)
  recomputeNow()
}

function onSlideChanged(event?: SlideChangedEvent) {
  cancelDrag()
  if (props.reveal?.isScrollView?.()) {
    transitionToken++
    transitioning.value = false
    scheduleRecompute()
    return
  }
  const token = ++transitionToken
  transitioning.value = true
  projectedPins.value = []
  pendingPin.value = null
  void waitForSlideSettle(token, event?.currentSlide ?? null)
}

function onOverviewShown() {
  cancelDrag()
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
    previous.off('overviewshown', onOverviewShown)
    previous.off('overviewhidden', onOverviewHidden)
    previous.off('resize', onRevealResize)
  }
  scrollViewport?.removeEventListener('scroll', onScroll)
  scrollViewport = null

  if (instance) {
    instance.on('slidechanged', onSlideChanged)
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
  previous?.removeEventListener('animationend', scheduleRecompute)
  resizeObserver?.disconnect()
  resizeObserver = null
  observedSection = null
  if (stage) {
    stage.addEventListener('click', handleStageClickCapture, true)
    stage.addEventListener('load', handleImageLoad, true)
    // The lightbox scales its image up as it opens.
    stage.addEventListener('animationend', scheduleRecompute)
    resizeObserver = new ResizeObserver(scheduleRecompute)
    resizeObserver.observe(stage)
    scheduleRecompute()
  }
}, { immediate: true })

watch(
  [() => props.visible, () => props.pins, () => props.movingThreadId, () => props.selectedThreadId, () => props.pendingAnchor, () => props.currentIndices],
  scheduleRecompute,
  { deep: true },
)

watch(() => props.revealRoot, (root) => {
  overlayObserver?.disconnect()
  overlayObserver = null
  if (!root)
    return
  overlayObserver = new MutationObserver(() => {
    if (lightboxTarget.value && !lightboxElement()) {
      lightboxTarget.value = null
      const { h = 0, v = 0 } = props.reveal?.getIndices() ?? {}
      emit('slideShown', { h, v })
    }
    scheduleRecompute()
  })
  overlayObserver.observe(root, { childList: true, subtree: true })
}, { immediate: true })

onMounted(() => {
  window.addEventListener('keydown', handleKeydown, true)
  window.addEventListener('resize', scheduleRecompute, { passive: true })
})

onBeforeUnmount(() => {
  transitionToken++
  cancelDrag()
  if (rafId !== undefined)
    cancelAnimationFrame(rafId)
  window.removeEventListener('keydown', handleKeydown, true)
  window.removeEventListener('resize', scheduleRecompute)
  props.stageRoot?.removeEventListener('click', handleStageClickCapture, true)
  props.stageRoot?.removeEventListener('load', handleImageLoad, true)
  props.stageRoot?.removeEventListener('animationend', scheduleRecompute)
  scrollViewport?.removeEventListener('scroll', onScroll)
  resizeObserver?.disconnect()
  observedSection = null
  overlayObserver?.disconnect()
  if (props.reveal) {
    props.reveal.off('slidechanged', onSlideChanged)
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
    :class="{ 'is-pinning': pinning, 'is-moving': movingThreadId !== null }"
  >
    <div
      v-if="pinning"
      ref="banner"
      tabindex="-1"
      class="tailwind-app deck-comment-pin-banner pointer-events-auto absolute top-3 left-1/2 z-40 flex w-max max-w-[calc(100%-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-lg border border-default bg-default/95 px-3 py-1.5 text-sm text-default shadow-md outline-none backdrop-blur-sm focus-visible:ring-2 focus-visible:ring-primary"
      :role="movingThreadId === null ? 'status' : 'group'"
      :aria-label="movingThreadId === null ? undefined : t('deck.comments.moveModeHintKeys')"
    >
      <UIcon
        name="i-lucide-map-pin"
        class="size-4 shrink-0 text-primary"
      />
      <span v-if="movingThreadId === null">{{ t('deck.comments.pinModeHint') }}</span>
      <template v-else>
        <span class="md:hidden">{{ t('deck.comments.moveModeHint') }}</span>
        <span class="max-md:hidden">{{ t('deck.comments.moveModeHintKeys') }}</span>
      </template>
      <UButton
        v-if="movingThreadId === null"
        size="xs"
        color="neutral"
        variant="soft"
        @click="emit('commentSlide')"
      >
        {{ t('deck.comments.commentWithoutPin') }}
      </UButton>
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
        'is-movable': pin.movable,
        'is-dragging': movingThreadId === pin.id || (activeDrag?.threadId === pin.id && activeDrag.moved),
      }"
      :style="pinStyle(pin)"
      :aria-label="pin.label"
      :aria-pressed="pin.selected"
      :title="pin.movable ? t('deck.comments.movePinHint') : undefined"
      :data-comment-pin="pin.id"
      :data-comment-pin-movable="pin.movable ? 'true' : undefined"
      @pointerdown="event => onPinPointerDown(event, pin)"
      @dragstart.prevent
      @click.stop="onPinClick(pin.id)"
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

    <div
      v-if="shownThread && !pinning && !lightboxTarget"
      class="tailwind-app pointer-events-auto absolute inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-40 flex items-center gap-3 rounded-lg border border-default bg-default/95 px-3 py-2 text-default shadow-md backdrop-blur-sm md:hidden"
      data-comment-shown
    >
      <span
        v-if="shownThread.pinNumber !== null"
        class="inline-flex size-5 shrink-0 items-center justify-center rounded-full rounded-bl-xs text-[11px] font-semibold tabular-nums text-white"
        :class="shownThread.thread.status === 'resolved' ? 'bg-slate-500' : 'bg-primary'"
      >
        {{ shownThread.pinNumber }}
      </span>
      <p class="line-clamp-2 min-w-0 flex-1 text-sm leading-snug">
        {{ shownThread.thread.messages.find(message => !message.deletedAt)?.body ?? t('deck.comments.deletedMessage') }}
      </p>
      <UButton
        class="shrink-0"
        size="sm"
        color="neutral"
        variant="soft"
        icon="i-lucide-message-square"
        @click="emit('openSidebar')"
      >
        {{ t('deck.comments.title') }}
      </UButton>
    </div>
  </div>

  <div
    v-if="lightboxTarget"
    class="deck-comment-lightbox-layer print:hidden"
  >
    <!-- The lightbox covers the commands of the deck. -->
    <div
      v-if="canComment && !sidebarShown && !pinning"
      class="tailwind-app pointer-events-auto absolute top-1.5 left-2"
    >
      <UButton
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-message-square-plus"
        @click="emit('startPinning')"
      >
        {{ t('deck.comments.pinAction') }}
      </UButton>
    </div>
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

    <span
      v-if="lightboxPendingPin"
      class="deck-comment-pin deck-comment-pin--pending"
      :style="{ transform: `translate(${lightboxPendingPin.left}px, ${lightboxPendingPin.top}px) translate(-50%, -100%)` }"
      aria-hidden="true"
    >
      <span class="deck-comment-pin__head">
        <span class="deck-comment-pin__label">+</span>
      </span>
    </span>
  </div>
</template>

<style scoped>
.deck-comment-layer {
  position: absolute;
  inset: 0;
  z-index: 30;
  pointer-events: none;
  overflow: hidden;
}

/* Above the lightbox of Reveal (99), for its pins and for the placement banner. */
.deck-comment-layer.is-pinning,
.deck-comment-lightbox-layer {
  z-index: 100;
}

.deck-comment-lightbox-layer {
  position: fixed;
  inset: 0;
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

@keyframes deck-comment-pin-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.deck-comment-pin.is-movable {
  cursor: grab;
  touch-action: none;
  user-select: none;
}

/* The click that gives the new point of a pin goes through the others. */
.is-moving .deck-comment-pin {
  pointer-events: none;
}

.deck-comment-pin.is-dragging {
  z-index: 5;
  cursor: grabbing;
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
  animation: deck-comment-pin-in 120ms ease-out;
}

.deck-comment-pin.is-dragging .deck-comment-pin__head {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ui-primary, #2563eb) 45%, transparent), 0 8px 18px rgba(15, 23, 42, 0.36);
  animation: none;
}

@media (prefers-reduced-motion: reduce) {
  .deck-comment-pin__head {
    animation: none;
  }
}

.deck-comment-pin__label {
  display: inline-block;
  transform: rotate(45deg);
}

.deck-comment-pin:hover .deck-comment-pin__head {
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

/* A dark ring in a white one shows on any slide, and on a selected pin. */
.deck-comment-pin:focus-visible .deck-comment-pin__head {
  box-shadow: 0 0 0 3px #0f172a, 0 0 0 5px #fff;
  opacity: 1;
}

.deck-comment-pin--pending {
  pointer-events: none;
}

.deck-comment-pin--pending .deck-comment-pin__head {
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ui-primary, #2563eb) 28%, transparent), 0 4px 12px rgba(15, 23, 42, 0.3);
}
</style>
