import type { OutlineSlide } from '@vignettes/core/deck'
import { deckOutline, parserIdFor, splitFrontmatter } from '@vignettes/core/deck'

const outline = (raw: string) => deckOutline(raw, parserIdFor(splitFrontmatter(raw).data))

/**
 * The place in `later` of the slide that stands at `slide` (`h/v`) in `earlier`:
 * the slide with the same text, or with the same title once it changed. None
 * when no slide, or more than one, answers.
 */
export function slideInText(slide: string, earlier: string, later: string): string | undefined {
  if (earlier === later)
    return slide
  const before = outline(earlier)
  const shown = before.find(({ h, v }) => `${h}/${v}` === slide)
  if (!shown)
    return undefined
  const after = outline(later)
  for (const read of [
    (raw: string, { from, to }: OutlineSlide) => raw.slice(from, to).trim(),
    (_: string, { title }: OutlineSlide) => title?.text,
  ]) {
    const written = read(earlier, shown)
    const [found, ...others] = after.filter(candidate => read(later, candidate) === written)
    if (written && found && !others.length && before.filter(candidate => read(earlier, candidate) === written).length === 1)
      return `${found.h}/${found.v}`
  }
  return undefined
}
