import type { CommentAnchorFrame } from '#shared/comments'

/**
 * Resolves the rendered leaf `<section>` for `(indexH, indexV)` in both
 * standard Reveal mode and mobile `scrollView` (where Reveal wraps each slide
 * inside `.scroll-page` and tags the `<section>` with `data-index-h`/`data-index-v`).
 */
export function sectionElementAt(
  revealRoot: HTMLElement | null,
  indexH: number,
  indexV: number,
): HTMLElement | null {
  if (!revealRoot)
    return null
  const slidesRoot = revealRoot.querySelector('.slides')
  if (!slidesRoot)
    return null

  if (slidesRoot.querySelector('.scroll-page')) {
    const exact = slidesRoot.querySelector<HTMLElement>(
      `.scroll-page section[data-index-h="${indexH}"][data-index-v="${indexV}"]`,
    )
    if (exact)
      return exact
    if (indexV === 0) {
      return slidesRoot.querySelector<HTMLElement>(
        `.scroll-page section[data-index-h="${indexH}"]:not([data-index-v])`,
      )
    }
    return null
  }

  const topSections = Array.from(slidesRoot.children).filter((el): el is HTMLElement => el.tagName === 'SECTION')
  const top = topSections[indexH]
  if (!top)
    return null
  const verticalSections = Array.from(top.children).filter((el): el is HTMLElement => el.tagName === 'SECTION')
  if (verticalSections.length > 0)
    return verticalSections[indexV] ?? null
  return indexV === 0 ? top : null
}

/**
 * Returns `(h, v)` Reveal indices for a leaf slide `<section>` in both
 * standard Reveal mode and mobile `scrollView`.
 */
export function leafSectionIndices(
  revealRoot: HTMLElement | null,
  section: HTMLElement,
): { h: number, v: number } | null {
  const attrH = section.getAttribute('data-index-h')
  if (attrH !== null) {
    const h = Number.parseInt(attrH, 10)
    const attrV = section.getAttribute('data-index-v')
    const v = attrV !== null ? Number.parseInt(attrV, 10) : 0
    if (Number.isInteger(h) && h >= 0 && Number.isInteger(v) && v >= 0)
      return { h, v }
  }

  const slidesRoot = revealRoot?.querySelector('.slides')
  if (!slidesRoot)
    return null
  const topSections = Array.from(slidesRoot.children).filter((el): el is HTMLElement => el.tagName === 'SECTION')
  if (section.parentElement === slidesRoot) {
    const h = topSections.indexOf(section)
    return h >= 0 ? { h, v: 0 } : null
  }
  const parent = section.parentElement
  if (parent?.tagName === 'SECTION' && parent.parentElement === slidesRoot) {
    const h = topSections.indexOf(parent)
    if (h < 0)
      return null
    const verticalSections = Array.from(parent.children).filter((el): el is HTMLElement => el.tagName === 'SECTION')
    const v = verticalSections.indexOf(section)
    return v >= 0 ? { h, v } : null
  }
  return null
}

/** Ordered `StoryFrame` media elements carrying anchor metadata inside a slide section. */
export function frameElementsIn(section: Element | null | undefined): HTMLElement[] {
  if (!section)
    return []
  return Array.from(section.querySelectorAll<HTMLElement>('.story-frame__media[data-story-frame-kind][data-story-frame-src]'))
}

/** Extracts anchor descriptors for every `StoryFrame` inside a slide section. */
export function readFramesFromSection(section: Element | null | undefined): CommentAnchorFrame[] {
  const frames: CommentAnchorFrame[] = []
  frameElementsIn(section).forEach((element, index) => {
    const kind = element.dataset.storyFrameKind
    const src = element.dataset.storyFrameSrc
    if ((kind === 'image' || kind === 'iframe') && src)
      frames.push({ index, kind, src })
  })
  return frames
}
