import type { Slide } from '@vignettes/core/deck'
import type { DeckMessages } from '@vignettes/core/render'
import type { Component, ComputedRef, InjectionKey } from 'vue'

// Lets a component of a slide tell Reveal that it added or moved fragments, provided by `RevealPresentation`.
export const REVEAL_SYNC: InjectionKey<() => void> = Symbol('revealSync')

// The frontmatter of the deck, read by the components that an extension adds.
export const DECK_METADATA: InjectionKey<ComputedRef<Readonly<Record<string, unknown>>>>
  = Symbol('deckMetadata')

/**
 * Gives an image, a sound or a video of the deck another address, such as a
 * `blob:` address of an image the host keeps, provided by the page that shows the deck.
 * Undefined leaves the source at its own address.
 */
export const DECK_IMAGE_URL: InjectionKey<(src: string) => string | undefined>
  = Symbol('deckImageUrl')

/**
 * Takes the place of each web page and of each story of a slide, provided by a
 * view that loads none of them, as a thumbnail of the editor. It fills the box
 * of the frame, and `name` is the component of the deck that shows the page.
 */
export const FRAME_STAND_IN: InjectionKey<Component<{ name: string }>>
  = Symbol('frameStandIn')

/**
 * Says that the host serves the stylesheets of the themes it knows and no other,
 * provided by the page that shows the deck: it asks for none under the name of
 * an unknown theme, which the person wrote.
 */
export const KNOWN_THEMES_ONLY: InjectionKey<boolean>
  = Symbol('knownThemesOnly')

// The chrome texts in the language of the deck, provided by `RevealPresentation`.
export const DECK_MESSAGES_KEY: InjectionKey<ComputedRef<DeckMessages>>
  = Symbol('deckMessages')

/** Whether the texts of the deck follow the French typography, provided by `RevealPresentation`. */
export const FRENCH_TYPOGRAPHY: InjectionKey<ComputedRef<boolean>>
  = Symbol('frenchTypography')

/** A component of a slide that threw while it rendered, which the slide draws without it. */
export interface SlideRenderFailure {
  slide: Slide
  /** The names the deck writes the component under, `i` and `IconInline` for the icon. */
  names: string[]
  /** Its rank among the components of the slide written under these names, from zero. */
  index: number
}

/**
 * Receives the render failures of the slides of a deck, provided by a page
 * that lists them, as the editor does. `owner` stands for one mounted deck:
 * each call replaces its list, and an empty list clears it.
 */
export const SLIDE_RENDER_FAILURES: InjectionKey<(owner: symbol, failures: readonly SlideRenderFailure[]) => void>
  = Symbol('slideRenderFailures')

/**
 * Names an unknown component of a slide for the author, provided by the page
 * that edits the deck: the preview frames the content of the component with
 * this label, and a deck read elsewhere shows the content alone.
 */
export const UNKNOWN_COMPONENT_LABEL: InjectionKey<(name: string) => string>
  = Symbol('unknownComponentLabel')
