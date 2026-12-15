import type { ParseOptions, Slide } from '@vignettes/core/deck'
import type { PresentationData } from '../types/presentation.ts'
import { frontmatterSource, parserIdFor, splitFrontmatter } from '@vignettes/core/deck'
import { themedReveal } from '@vignettes/core/theme'
import { defaultMetadata } from '../config/presentation.ts'
import { parseSettled } from './settled-parse.ts'
import { PARSERS } from './slide-ast.ts'

export { forgetParsedSlides } from './slide-ast.ts'

/** What the text of a deck says by itself, whatever the themes of the application that draws it. */
export interface PresentationReading {
  slides: Slide[]
  /** The frontmatter, with the title MDC finds in the body when the frontmatter names none. */
  frontmatter: Record<string, unknown>
}

/** Reads the text of a deck for the server render in place of the process that draws it, when the host provides it. */
export type ReadPresentation = (raw: string, page: { slug: string, draft: boolean }) => Promise<PresentationReading>

/** Reads the text of a deck. Some texts take seconds to read, or exhaust the memory. */
export async function readPresentationText(raw: string, options?: ParseOptions): Promise<PresentationReading> {
  // MDC reads the metadata from the frontmatter alone, and takes the title from
  // the first heading of the body when the frontmatter names none.
  const ast = await parseSettled(splitFrontmatter(raw).data.title ? frontmatterSource(raw) : raw)
  const frontmatter: Record<string, unknown> = ast.data || {}
  // The deck's `syntax.split` selects heading vs separator via the shared port.
  const parser = PARSERS[parserIdFor(frontmatter)]
  // `?? []` keeps `slides` an array even if a parser degrades, so downstream
  // `.slides.length` guards can never read `.length` of undefined.
  const slides = (await parser.parse(raw, frontmatter, options)) ?? []
  return { slides, frontmatter }
}

/** The data a deck is drawn from: its reading, with the defaults and the theme registered in this process. */
export function presentationOf({ slides, frontmatter }: PresentationReading): PresentationData {
  const metadata = { ...defaultMetadata(), ...frontmatter }
  metadata.reveal = themedReveal(metadata)
  return { slides, metadata }
}

/**
 * Reads a deck and builds its data in one process. The previews of the browser
 * call it, as do the deck routes, except in a server render whose host provides
 * the reading: both show the same slides.
 */
export async function buildPresentationData(raw: string, options?: ParseOptions): Promise<PresentationData> {
  return presentationOf(await readPresentationText(raw, options))
}

/** The `data.reason` of the error by which a host refuses to read a text that takes too much time or memory. */
export const TOO_HEAVY_DECK = 'deck-too-heavy'
