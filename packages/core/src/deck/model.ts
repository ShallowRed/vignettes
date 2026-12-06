import type { SlideLayout } from './layout.ts'

/**
 * A slide a parser produces. It keeps MDC AST nodes as `unknown` to stay
 * framework-free; only renderers interpret them.
 */
export interface Slide {
  header?: unknown
  /** Text above the heading (chapter label, context tag). */
  pretitle?: unknown
  /** Text below the heading in an hgroup (section tagline). */
  subtitle?: unknown
  body: unknown
  verticalSlides?: Slide[]
  headingLevel?: string
  /** A `##` slide made of its heading and at most one short paragraph (see `isSectionSlide`). */
  section?: boolean
  /** The image of `:slide-background`. */
  backgroundImage?: string
  /** The settings of `:layout` (see `readLayout`). */
  layout?: SlideLayout
  /** A component of the slide takes the whole slide, so the slide has no header and body split. */
  fullSlide?: boolean
  quicklink?: { text: string, href: string }
  /** A fingerprint of the source text: the renderer keys the slide by it, so a slide keeps its components while its text stays the same. */
  key?: string
}

/**
 * The role of a slide, named by the heading level of its theme surface: `h1`
 * for the title slide, `h2` for a section, `h3` for a content slide. A `##`
 * slide that is not a section is a content slide.
 */
export function surfaceLevel(slide: Pick<Slide, 'headingLevel' | 'section'>): string | undefined {
  return slide.headingLevel === 'h2' && !slide.section ? 'h3' : slide.headingLevel
}

/** The title slide of a deck: the first slide with a heading, else the first slide. */
export function titleSlideIndex(slides: readonly Pick<Slide, 'headingLevel'>[]): number {
  const index = slides.findIndex(slide => slide.headingLevel)
  return index === -1 ? 0 : index
}
