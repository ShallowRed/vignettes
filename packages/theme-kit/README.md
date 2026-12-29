# @vignettes/theme-kit

The SCSS base of every [Vignettes](https://github.com/ShallowRed/vignettes) theme: the tokens that the components read, the Reveal.js patches, the slide skeleton, the media layouts, the spacing and the quicklinks. A theme sets its colors, its typography and its sizes on it.

## Use

```scss
// mytheme.scss
@use 'pkg:@vignettes/theme-kit';

:root {
  --accent: #e63946;
  --accent-soft: #fbdcdf;
  --accent-bg: #fef4f5;
  --surface: #ffffff;
  --surface-contrast: #1d1d1d;
  --on-contrast: #ffffff;
  --text-default: #1d1d1d;
  --text-title: #000000;
  --text-mention: #666666;
}

.reveal h1 { font-size: 3em; }
```

Inside a Vignettes application, `pnpm build:themes` compiles every theme it finds. Elsewhere, compile the file with the package importer of Sass 1.71 or later, which resolves [`pkg:`](https://sass-lang.com/documentation/at-rules/use/#pkg):

```js
import * as sass from 'sass'

const { css } = sass.compile('mytheme.scss', {
  importers: [new sass.NodePackageImporter()],
})
```

## The token contract

A component reads these custom properties and no other, so that it works under every theme. A theme sets them, and the kit gives each one a default.

- `--accent` is the primary color, for links, dividers and accents.
- `--accent-soft` is a lighter accent, for hover tints.
- `--accent-bg` is a very light tint, for callout backgrounds.
- `--accent-strong` is the accent mixed with the title color, for text on `--accent-soft` or `--accent-bg`, derived from `--accent` by default.
- `--accent-line` is the accent mixed with the surface, for the outlines of a diagram: the cards, the subject regions and the edge labels, derived from `--accent` by default.
- `--accent-on-contrast` is the accent mixed with white, for a mark on `--surface-contrast` or on a dark code block, derived from `--accent` by default.
- `--surface` is the page background.
- `--surface-contrast` is the inverse surface, for dark blocks and code panels.
- `--on-contrast` is the text color on `--surface-contrast`.
- `--text-default` colors the body text, `--text-title` the headings and strong text, `--text-mention` the muted text (captions, small print).
- `--border`, `--radius` and `--shadow` give the outline, the corners and the elevation of a box drawn by a component.
- `--code-min-size` is the smallest size of a code block, in slide units, `0px` by default.
- `--text-step-1` to `--text-step-4` are the type scale above the body text, in `em` of the text around, a ratio of 1.2 apart by default: the headings inside the body and the sizes of `::Highlight` read them.
- `--flow-space` is the space inside a group of text of the body of a content slide: between a heading and its paragraph, two paragraphs, a paragraph and its list, two list items. `--block-space` is the space above and below a block other than text (columns, a diagram, an image, a `::Quote`, a `::Highlight`, code), `--heading-space-before` the space above a heading of the body. Each is in `em` of the element that carries the margin.
- `--measure` is the maximum line length of a paragraph or a list of the body of a content slide, `60ch` by default.
- `--text-size-ratio` is the ratio between two steps of the body of a slide (`:layout{text=…}`), `1.125` by default, and `--text-min-size` the size the body never goes below, in slide pixels, `16px` by default. A theme that sets the size of `.slide-content-pane > article` itself replaces these steps.
- `--slide-padding-x` and `--slide-padding-y` are the insets of a slide. `--slide-inset-scale`, `0.5` under `:layout{inset="tight"}`, multiplies them into `--slide-inset-x` and `--slide-inset-y`, which a theme reads to place an element against the edge of the slide.
- `--slide-edge-x` and `--slide-edge-y` are the space between the slide and the edge of the screen or of the printed page, which the kit computes and a theme reads. An image in `cover` beside the text crosses it to reach the edge.
- `--slide-heading-min-height` is the height a content slide keeps for its heading, and `--slide-body-padding-y` the space above and below its body. A theme sets them on `.reveal`.
- `--code-surface` and `--code-surface-dark` are the backgrounds of the code themes `clair` and `nuit`. By default they are the light and dark backgrounds of GitHub's code, `#f6f8fa` and `#24292e`, whatever the surface of the theme.

The kit derives three more tokens from the text intensities, at the root of the page: `--on-surface-title`, `--on-surface-default` and `--on-surface-mention`. A component that paints its own surface, such as a diagram card or a story frame, sets the text of that surface from them. A slide that changes its text colors, such as a dark section divider, leaves that surface with its dark text.

## The card palette

`color="green"` on a node or a region of a diagram (`@vignettes/schemas`) reads three properties: `--palette-green-text` for the title and the icon of the node or the region, `--palette-green-bg` for the surface of a region and `--palette-green-main` for its outline. The kit defines `blue`, `green`, `yellow`, `orange`, `brown`, `pink`, `purple` and `grey`. A theme redefines these properties, and adds names of its own with the same three properties. A name the theme leaves undefined takes the accent tokens.

## What it changes in Reveal

- The text of the slides is aligned to the left.
- Each slide is a flex skeleton for its role, `slide-h1`, `slide-h2` or `slide-h3`, that aligns its content as `:layout{align}` asks.
- Inline `code` is an inline box that breaks only when it is longer than the line, and the punctuation next to it stays on its line.
- The rhythm tokens set the vertical margins of the blocks of a content slide, over those a theme or a component writes.

## The base skin

```scss
@use 'pkg:@vignettes/theme-kit/base';
```

The base skin applies the nine color tokens to the page background, the text, the headings, the links, inline code, quotes, list markers and the navigation controls, with a system font. With the layout preset, a theme can consist of the tokens alone: [examples/themes](https://github.com/ShallowRed/vignettes/tree/main/examples/themes) holds a dark theme and a brand theme written that way. A theme that draws these elements itself leaves the base skin out.

## The layout preset

```scss
@use 'pkg:@vignettes/theme-kit/presets/layout';
```

The preset gives a theme the type scale and the spacing of the French state design system, and leaves the colors to the theme. For the full theme, use [@vignettes/theme-dsfr](https://github.com/ShallowRed/vignettes/blob/main/packages/theme-dsfr/README.md).

## Reference

[The theme system](https://github.com/ShallowRed/vignettes/blob/main/docs/theme-system.md) describes the manifest of a theme, its compilation, its publication and the classes of the slides.

## License

MIT
