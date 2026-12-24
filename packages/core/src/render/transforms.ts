import type { DeckMetadata } from '../deck/extensions.ts'
import type { MediaLayout, MediaPosition, MediaType } from '../deck/layout.ts'
import type { Slide } from '../deck/model.ts'
import type { ThemeBackgrounds } from '../deck/schema.ts'
import { deckComponents } from '../deck/components.ts'
import { mediaSchemes, parseMediaReference } from '../deck/extensions.ts'
import { inferMediaType } from '../deck/layout.ts'
import { surfaceLevel } from '../deck/model.ts'
import { isDeckUrl, isRefusedEmbedUrl } from '../deck/urls.ts'
import { getThemeTokens } from '../theme/tokens.ts'

// Pure steps over a slide that the renderers share: media resolution and
// background resolution.

export interface SlideMedia {
  src: string
  type: 'iframe' | 'image'
  /** The component that shows this media in the text of a slide. */
  component: string
  alt: string
  fit: 'cover' | 'contain'
  position: MediaPosition
  scaled: boolean
  interactive: boolean
  viewport: number
  hasLightbox: boolean
  hint?: string
  previewLink?: string
  previewImage?: string
}

/**
 * The address a media pane loads and its type: the frame that the scheme of a
 * media reference resolves, which the page must be able to load, or `src` with
 * the type `inferMediaType` gives.
 */
function mediaSource(media: MediaLayout, meta: DeckMetadata): { src: string, type: MediaType, component?: string } | undefined {
  const reference = parseMediaReference(media.src)
  if (!reference)
    return media.src ? { src: media.src, type: inferMediaType(media.src, media.type) } : undefined
  const src = mediaSchemes().find(scheme => scheme.name === reference.scheme)?.resolve(reference.id, meta)
  return isDeckUrl(src, 'page') && !isRefusedEmbedUrl(src) ? { src, type: 'iframe', component: mediaSchemeComponent(reference.scheme) } : undefined
}

/**
 * The media pane of a slide, whose media references resolve with the
 * frontmatter `meta`. Returns null when the slide has no pane (no media, or a
 * media behind the text), or when its address is outside `isDeckUrl`.
 */
export function resolveSlideMedia(
  media: MediaLayout | undefined,
  meta: DeckMetadata = {},
): SlideMedia | null {
  if (!media || media.placement === 'behind')
    return null
  const source = mediaSource(media, meta)
  if (!source)
    return null

  const { src, type } = source
  if (!isDeckUrl(src, type === 'image' ? 'image' : 'page'))
    return null
  const scaled = type === 'iframe' && media.fit !== 'contain'

  return {
    src,
    type,
    component: source.component ?? (type === 'image' ? 'Image' : 'Iframe'),
    alt: media.alt,
    fit: media.fit,
    position: media.position,
    scaled,
    // Without a lightbox, a scaled page is interactive in place.
    interactive: scaled && !media.lightbox,
    viewport: media.viewport,
    hasLightbox: media.lightbox,
    hint: media.hint,
    previewLink: (media.lightbox && type === 'iframe') ? src : undefined,
    previewImage: (media.lightbox && type !== 'iframe') ? src : undefined,
  }
}

/** The name of the component whose `layout` key sends its references of `scheme` to `:layout`; undefined when none does. */
function mediaSchemeComponent(scheme: string): string | undefined {
  return deckComponents().find(component => Object.values(component.layout?.references ?? {}).includes(scheme))?.name
}

/** The image a slide lays behind its text with `:layout{media="behind"}`, when its address is an image address. */
export function behindMedia(slide: Pick<Slide, 'layout'>): MediaLayout | undefined {
  const media = slide.layout?.media
  return media?.placement === 'behind' && isDeckUrl(media.src, 'image') ? media : undefined
}

// Precedence: media behind the text → slide-level backgroundImage override →
// deck frontmatter backgrounds map → theme tokens' background for the slide's
// `surfaceLevel`.
export function resolveSlideBackground(
  slide: Pick<Slide, 'headingLevel' | 'section' | 'backgroundImage' | 'layout'>,
  theme?: string,
  customBackgrounds?: ThemeBackgrounds,
): string | undefined {
  const behind = behindMedia(slide)
  if (behind)
    return behind.src
  if (slide.backgroundImage)
    return slide.backgroundImage
  const backgrounds = customBackgrounds ?? getThemeTokens(theme)?.backgrounds
  if (!backgrounds)
    return undefined
  const level = surfaceLevel(slide) as keyof ThemeBackgrounds | undefined
  // A frontmatter the schema refuses is drawn as it is written, and the schema
  // accepts keys it does not name: a value is not a string by construction.
  return [level && backgrounds[level], backgrounds.default].find(value => typeof value === 'string')
}
