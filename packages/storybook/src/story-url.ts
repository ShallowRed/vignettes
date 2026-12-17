// The addresses of the stories of a Storybook, and the ratios of their frames.

import { isDeckUrl, parseMediaReference } from '@vignettes/core/deck'

/** The media scheme of a story of the deck's Storybook: `src="story:<id>"` or `href="story:<id>"`. */
export const STORY_SCHEME = 'story'

export interface StoryUrlOptions {
  /** Reveal Storybook UI chrome (toolbar) instead of the bare canvas. */
  full?: boolean
  /** Extra Storybook globals, e.g. `{ backgrounds: '!hex(fff)' }`. */
  globals?: Record<string, string>
}

/**
 * The folder of a Storybook at `base`, without a trailing slash. An address
 * copied from the browser bar while a story is open carries the query of the
 * Storybook UI and may end with its page: the folder stays.
 */
export function storybookRoot(base: string): string {
  return base.split(/[?#]/)[0]!.replace(/\/(?:index|iframe)\.html$/, '').replace(/\/+$/, '')
}

/** Returns the `iframe.html?id=…` URL, or undefined when base/story missing or the base is outside `isDeckUrl`. */
export function buildStoryUrl(
  base?: string,
  story?: string,
  options: StoryUrlOptions = {},
): string | undefined {
  if (!base || !story || !isDeckUrl(base))
    return undefined
  const clean = storybookRoot(base)
  const path = options.full ? 'index.html?path=/story' : 'iframe.html?id'
  const sep = options.full ? '/' : '='
  const params = new URLSearchParams()
  if (!options.full)
    params.set('viewMode', 'story')
  if (options.globals && Object.keys(options.globals).length > 0) {
    const globals = Object.entries(options.globals)
      .map(([k, v]) => `${k}:${v}`)
      .join(';')
    params.set('globals', globals)
  }
  const query = params.toString()
  return `${clean}/${path}${sep}${encodeURIComponent(story)}${query ? `&${query}` : ''}`
}

// Named aspect ratios plus passthrough for raw `w/h`; returns a CSS aspect-ratio.
export function resolveAspectRatio(ratio?: string): string | undefined {
  if (!ratio)
    return undefined
  const named: Record<string, string> = {
    desktop: '16 / 10',
    wide: '16 / 9',
    classic: '4 / 3',
    photo: '3 / 2',
    square: '1 / 1',
    mobile: '9 / 16',
    portrait: '3 / 4',
  }
  if (named[ratio])
    return named[ratio]
  if (/^\d+\s*\/\s*\d+$/.test(ratio))
    return ratio.replace(/\s+/g, ' ')
  return undefined
}

/** The address of the Storybook that a deck gives under its `storybook` key. */
export function deckStorybook(meta: Readonly<Record<string, unknown>>): string | undefined {
  return typeof meta.storybook === 'string' ? meta.storybook : undefined
}

/** The text of a frame whose story has no address: no story, or no `storybook` key. */
export const STORY_MISSING = {
  fr: 'Indiquez une story, avec la clé storybook dans l\'en-tête de la présentation, ou une adresse dans src.',
  en: 'Set a story, with the storybook key in the deck header, or an address in src.',
} as const

/** Localized label for a `StoryFrame` external link pointing to a Storybook story. */
export const STORY_LINK_LABEL = {
  fr: 'Ouvrir dans Storybook',
  en: 'Open in Storybook',
} as const

/** Localized label for a `StoryFrame` external link pointing to a regular URL. */
export const FRAME_LINK_LABEL = {
  fr: 'Ouvrir le lien',
  en: 'Open link',
} as const

/**
 * Resolves the optional `href` attribute of `StoryFrame`: either a `story:<id>`
 * reference opened in full Storybook UI, or a validated page URL (`isDeckUrl`).
 */
export function resolveFrameHref(
  href: string | undefined,
  meta: Readonly<Record<string, unknown>>,
): { url: string, isStory: boolean } | undefined {
  const raw = href?.trim()
  if (!raw)
    return undefined
  const ref = parseMediaReference(raw)
  if (ref) {
    if (ref.scheme !== STORY_SCHEME)
      return undefined
    const url = buildStoryUrl(deckStorybook(meta), ref.id, { full: true })
    return url ? { url, isStory: true } : undefined
  }
  return isDeckUrl(raw, 'page') ? { url: raw, isStory: false } : undefined
}

/** Anchor `data-story-frame-*` attributes emitted on `.story-frame__media` when the frame has a source. */
export function storyFrameAnchorAttributes(input: {
  missing: boolean
  isIframe: boolean
  story?: string
  storyResolved: boolean
  src?: string
  fit: 'cover' | 'contain'
  label?: string
  title?: string
}): Record<string, string | undefined> {
  if (input.missing)
    return {}
  const canonicalSrc = input.storyResolved && input.story ? `${STORY_SCHEME}:${input.story}` : input.src
  return {
    'data-story-frame-kind': input.isIframe ? 'iframe' : 'image',
    'data-story-frame-src': canonicalSrc,
    'data-story-frame-fit': input.fit,
    'data-story-frame-label': input.label || input.title || undefined,
  }
}
