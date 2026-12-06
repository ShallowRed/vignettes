import type { DeckMeta, DeckMetadata, Slide } from '@vignettes/core/deck'
import { deckBrand, resolveSlideBackground, resolveSlideMedia } from '@vignettes/core/render'

/** The addresses of the images the renderers load for `slides`: the image media, the backgrounds and the operator's logo. */
export function loadedImages(slides: Slide[], meta: Pick<DeckMeta, 'theme' | 'backgrounds' | 'brand'> & DeckMetadata): string[] {
  const images = (slide: Slide): (string | undefined)[] => {
    const media = resolveSlideMedia(slide.layout?.media, meta)
    return [media?.type === 'image' ? media.src : undefined, resolveSlideBackground(slide, meta.theme, meta.backgrounds), ...(slide.verticalSlides ?? []).flatMap(images)]
  }
  return [...slides.flatMap(images), deckBrand(meta)?.operator?.src].filter((url): url is string => Boolean(url))
}
