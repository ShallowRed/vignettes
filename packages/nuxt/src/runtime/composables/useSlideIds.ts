import type { Ref } from 'vue'
import type { Slide } from '../types/presentation.ts'
import { getTextContent, slugify } from '@vignettes/core/slugify'
import { computed } from 'vue'

/**
 * Deduplicated heading-based HTML ids ("en-resume", "en-resume-1", …).
 * Vertical id rules: inner[0] (H2 divider) gets no id; inner[1] inherits the
 * section id so #slug skips past the divider; inner[2+] get their own id.
 */
export function useSlideIds(slides: Ref<Slide[]>) {
  const slideIdMap = computed(() => {
    const counts = new Map<string, number>()

    function register(slide: { header?: any }): string | undefined {
      if (!slide?.header?.children?.length)
        return undefined
      const text = getTextContent(slide.header)
      const base = slugify(text, { lower: true, strict: true })
      if (!base)
        return undefined
      const n = counts.get(base) || 0
      counts.set(base, n + 1)
      return n === 0 ? base : `${base}-${n}`
    }

    return slides.value.map((section) => {
      if (section.verticalSlides?.length) {
        const verticalIds = section.verticalSlides.map(vs => register(vs))
        return { sectionId: verticalIds[0], verticalIds }
      }
      return { sectionId: register(section) }
    })
  })

  function getVerticalId(sectionIndex: number, vIndex: number): string | undefined {
    if (vIndex === 0)
      return undefined
    if (vIndex === 1)
      return slideIdMap.value[sectionIndex]?.sectionId
    return slideIdMap.value[sectionIndex]?.verticalIds?.[vIndex]
  }

  /**
   * Own deduplicated slug of the slide at `(sectionIndex, vIndex)`:
   * every slide of a vertical stack keeps its own slug, unlike `getVerticalId`
   * which omits `v = 0` and moves its slug onto `v = 1`.
   */
  function ownSlideSlug(sectionIndex: number, vIndex = 0): string | undefined {
    const entry = slideIdMap.value[sectionIndex]
    if (!entry)
      return undefined
    if (entry.verticalIds)
      return entry.verticalIds[vIndex]
    return vIndex === 0 ? entry.sectionId : undefined
  }

  return { slideIdMap, getVerticalId, ownSlideSlug }
}
