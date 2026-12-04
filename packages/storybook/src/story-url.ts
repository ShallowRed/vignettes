// The addresses of the stories of a Storybook, and the ratios of their frames.

import { isDeckUrl } from '@vignettes/core/deck'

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
