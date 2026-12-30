import type { MaybeRefOrGetter, Ref } from 'vue'
import { onBeforeUnmount, onMounted, ref, toValue, watch } from 'vue'

/** What a host that draws the bar of the preview above the editor shows in it, and where. */
export interface PreviewBar {
  /** The width of the preview, whose corner holds the bar. */
  width: number
  /** The slide under the caret. */
  slide: { h: number, v: number }
  /** The preview follows the caret. */
  follow: boolean
  /** The slide shows its fragments in several steps. */
  steps: boolean
  /** A panel, a menu or a tooltip of the editor passes over the place of the bar. */
  covered: boolean
}

interface HostBarOptions {
  stage: Readonly<Ref<HTMLElement | null>>
  /** The empty place of the bar, which mounts for such a host alone. */
  place: Readonly<Ref<HTMLElement | null>>
  slide: Readonly<Ref<{ h: number, v: number }>>
  follow: Readonly<Ref<boolean>>
  steps: MaybeRefOrGetter<boolean>
  changed: (bar: PreviewBar) => void
}

/** A menu enters the page, then takes its place, then may slide to it. */
const SETTLE_MS = 400

/** Whether something of the page is drawn over the element, at its corners or its middle. An element that lets the pointer through does not count. */
function isCovered(place: HTMLElement): boolean {
  const { left, right, top, bottom, width, height } = place.getBoundingClientRect()
  if (!width || !height)
    return false
  const points = [[left + 1, top + 1], [right - 1, top + 1], [left + 1, bottom - 1], [right - 1, bottom - 1], [left + width / 2, top + height / 2]] as const
  return points.some(([x, y]) => {
    const drawn = document.elementFromPoint(x, y)
    return drawn !== null && !drawn.contains(place) && !place.contains(drawn)
  })
}

/** Tells the state of the bar of the preview to a host that draws it, at each change. */
export function useHostBar({ stage, place, slide, follow, steps, changed }: HostBarOptions): void {
  const width = ref(0)
  const covered = ref(false)
  let frame = 0
  let settled = 0

  function look() {
    frame = 0
    if (!place.value)
      return
    covered.value = isCovered(place.value)
    if (performance.now() < settled)
      frame = requestAnimationFrame(look)
  }
  /** Looks at the place of the bar until what entered the page or moved has settled. */
  function watchPlace() {
    settled = performance.now() + SETTLE_MS
    frame ||= requestAnimationFrame(look)
  }

  const sizes = import.meta.client
    ? new ResizeObserver(() => {
        width.value = stage.value?.getBoundingClientRect().width ?? 0
        watchPlace()
      })
    : undefined
  const entries = import.meta.client ? new MutationObserver(watchPlace) : undefined

  onMounted(() => {
    if (!place.value || !stage.value)
      return
    width.value = stage.value.getBoundingClientRect().width
    sizes!.observe(stage.value)
    sizes!.observe(place.value)
    entries!.observe(document.body, { childList: true, subtree: true })
    document.addEventListener('animationend', watchPlace, true)
    document.addEventListener('transitionend', watchPlace, true)
    document.addEventListener('scroll', watchPlace, true)
    watch(() => ({ width: width.value, slide: { h: slide.value.h, v: slide.value.v }, follow: follow.value, steps: toValue(steps), covered: covered.value }), (bar, before) => {
      if (JSON.stringify(bar) !== JSON.stringify(before))
        changed(bar)
    }, { immediate: true })
  })
  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    sizes?.disconnect()
    entries?.disconnect()
    document.removeEventListener('animationend', watchPlace, true)
    document.removeEventListener('transitionend', watchPlace, true)
    document.removeEventListener('scroll', watchPlace, true)
  })
}
