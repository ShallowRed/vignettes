import type { Slide } from '@vignettes/nuxt/types'
import { useSlideIds } from '@vignettes/nuxt/slide-ids'
import { describe, expect, it } from 'vitest'
import { ref } from 'vue'

function heading(text: string): Slide['header'] {
  return { type: 'element', tag: 'h2', props: {}, children: [{ type: 'text', value: text }] }
}

function slide(title?: string, verticalSlides?: Slide[]): Slide {
  return {
    ...(title ? { header: heading(title) } : {}),
    ...(verticalSlides ? { verticalSlides } : {}),
  } as Slide
}

describe('useSlideIds', () => {
  it('keeps getVerticalId behavior while returning each slide own deduplicated slug', () => {
    const slides = ref<Slide[]>([
      slide('Introduction'),
      slide(undefined, [
        slide('Composants'),
        slide('Bouton principal'),
        slide('Bouton principal'),
      ]),
      slide('Composants'),
      slide(),
    ])

    const { slideIdMap, getVerticalId, ownSlideSlug } = useSlideIds(slides)

    expect(slideIdMap.value[0]?.sectionId).toBe('introduction')
    expect(getVerticalId(1, 0)).toBeUndefined()
    expect(getVerticalId(1, 1)).toBe('composants')
    expect(getVerticalId(1, 2)).toBe('bouton-principal-1')

    expect(ownSlideSlug(0, 0)).toBe('introduction')
    expect(ownSlideSlug(0, 1)).toBeUndefined()
    expect(ownSlideSlug(1, 0)).toBe('composants')
    expect(ownSlideSlug(1, 1)).toBe('bouton-principal')
    expect(ownSlideSlug(1, 2)).toBe('bouton-principal-1')
    expect(ownSlideSlug(2, 0)).toBe('composants-1')
    expect(ownSlideSlug(3, 0)).toBeUndefined()
    expect(ownSlideSlug(99, 0)).toBeUndefined()
  })
})
