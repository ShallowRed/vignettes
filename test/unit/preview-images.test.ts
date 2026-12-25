import { expect, it } from 'vitest'
import { placedImages } from '../../packages/editor/src/utils/preview-images'

const DECK = `---
title: T
brand: { operator: /media/logo.png }
backgrounds:
  h1: /images/fond.png
---

## Un

![Plan](</images/plan été.png>) ![Vue](/images/vue\\_large.png)

## Deux

::Image{src="https://example.org/photo.png?x=1&amp;y=2"}
::

<!-- note --> <img src="/images/html.png">

![Carte][carte]

<!-- ![Brouillon](/images/plan.png) -->

    ![Code](/images/code.png)

[carte]: /images/carte.png
`

const resolve = (src: string) => src.startsWith('/') ? `/espace${src}` : src

it('places each image drawn where the text writes it, escaped or encoded, outside the comments', () => {
  const drawn = ['/espace/media/logo.png', '/espace/images/fond.png', '/espace/images/plan%20%C3%A9t%C3%A9.png', '/espace/images/vue_large.png', 'https://example.org/photo.png?x=1&y=2', '/espace/images/html.png', '/espace/images/carte.png', '/espace/images/plan.png']
  const placed = placedImages(DECK, drawn, resolve)
  expect(placed.map(({ address, line }) => [address, line])).toEqual(drawn.slice(0, -1).map((address, index) => [address, [3, 5, 10, 10, 14, 17, 25][index]]))
  const lines = DECK.split('\n')
  // The flow style of `brand` has the place of its key.
  expect(placed.slice(1).map(({ line, column, length }) => lines[line - 1]!.slice(column, column + length))).toEqual(placed.slice(1).map(({ src }) => src))
})

it('gives no place to an image the preview does not draw, nor to one the text does not write', () => {
  expect(placedImages(DECK, ['/backgrounds/theme.svg'], resolve)).toEqual([])
})
