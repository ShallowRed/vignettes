import type { TextPlace } from '@vignettes/core/deck'
import type { RevealApi } from 'reveal.js'
import { deckImageSources, isRefusedEmbed } from '@vignettes/core/deck'

/** An image that the preview draws, with its place in the text. */
export interface PlacedImage extends TextPlace {
  /** The address as the deck writes it. */
  src: string
  /** The address the browser loads. */
  address: string
}

/**
 * The addresses of the images of the preview, on every slide: its `img`
 * elements and the backgrounds of its slides. An `http://` address, which the
 * check of a deck refuses, has its own problem in the editor.
 */
export function drawnImages(reveal: RevealApi): string[] {
  const root = reveal.getRevealElement()
  const addresses = [
    ...[...root.querySelectorAll('img')].map(img => img.getAttribute('src')),
    ...[...root.querySelectorAll('section[data-background-image]')].map(slide => slide.getAttribute('data-background-image')),
  ]
  return [...new Set(addresses)].filter(src => src !== null && src !== '' && !src.startsWith('data:') && !isRefusedEmbed('img', 'src', src)) as string[]
}

/** An address as the browser asks for it, to compare one the render encodes with the one the deck writes. */
function comparable(address: string): string {
  return URL.canParse(address, 'https://deck.invalid') ? new URL(address, 'https://deck.invalid').href : address
}

const ESCAPE_RE = /\\([\p{P}\p{S}])/gu

/** A value whose backslash escapes and `&amp;` the render decodes. */
function decoded(value: string): string {
  return value.replace(ESCAPE_RE, '$1').replaceAll('&amp;', '&')
}

/**
 * Each place of the text that writes one of the addresses `drawn`, which
 * `resolve` gives for the address written. An image the preview does not draw
 * has none, nor one the text does not write as such, a background of the theme for instance.
 */
export function placedImages(raw: string, drawn: readonly string[], resolve: (src: string) => string): PlacedImage[] {
  const addresses = new Map(drawn.map(address => [comparable(address), address]))
  return deckImageSources(raw).flatMap(({ value, line, column, length, commented }) => {
    const address = commented ? undefined : addresses.get(comparable(resolve(value))) ?? addresses.get(comparable(resolve(decoded(value))))
    return address === undefined ? [] : [{ src: value, line, column, length, address }]
  })
}

/** Whether the browser loads the image at `src`, without decoding it. */
export function loadsImage(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve(true)
    image.onerror = () => resolve(false)
    image.src = src
  })
}
