# @vignettes/theme-kit

The Sass base of every [Vignettes](https://vignettes.io) theme. Your theme sets a few CSS variables, and slides follow.

This package is not on npm. You use it from inside a Vignettes application, which compiles themes.

- [Create, check and publish a theme](https://github.com/ShallowRed/vignettes/blob/main/docs/theme-system.md)
- [Two complete examples](https://github.com/ShallowRed/vignettes/tree/main/examples/themes)

## A first theme

```scss
@use 'pkg:@vignettes/theme-kit';
@use 'pkg:@vignettes/theme-kit/base';
@use 'pkg:@vignettes/theme-kit/presets/layout';

:root {
  --accent: #c2410c;
  --accent-soft: #fed7aa;
  --accent-bg: #fff7ed;
  --surface: #fffdf9;
  --text-default: #3f3a36;
  --text-title: #1c1917;
  --text-mention: #78716c;
}
```

- The first line brings variables and the structure of slides. It is always needed.
- `base` applies colors to the background, titles, text and links. Without it, setting `--surface` or `--text-title` changes nothing on plain text. Leave it out only if you style these elements yourself.
- `presets/layout` sets text sizes and margins, and draws lists, tables and quotes. A rule your theme writes for them after it wins.

## Variables

Most default values are in [`_semantic-tokens.scss`](https://github.com/ShallowRed/vignettes/blob/main/packages/theme-kit/_semantic-tokens.scss).

- `--accent`: main color
- `--accent-soft`, `--accent-bg`: light tints of it, for hover and for backgrounds
- `--surface`: page background
- `--surface-contrast`, `--on-contrast`: dark blocks, and text on them
- `--text-default`, `--text-title`, `--text-mention`: body text, titles, captions
- `--border`, `--radius`, `--shadow`: boxes
- `--code-min-size`: smallest size of code
- `--code-surface`, `--code-surface-dark`: backgrounds of code
- `--text-small`: size of captions, tables, and texts of charts and diagrams
- `--text-step-1` to `--text-step-4`: text sizes above body text
- `--cover-size`, `--title-size`: sizes of the title of a cover or a section, and of a content slide, read by `presets/layout`
- `--leading`, `--leading-small`: line heights of body text and of small text
- `--text-size-ratio`, `--text-min-size`: used when an author asks for larger or smaller text on a slide
- `--measure`: longest line of text
- `--flow-space`, `--heading-space-before`: space between paragraphs, and before headings
- `--block-space`: space around images, columns and other blocks
- `--gutter`: space between two columns, and between text and its image
- `--slide-padding-x`, `--slide-padding-y`: margins of a slide
- `--slide-heading-min-height`, `--slide-body-padding-y`: height kept for a title, and space around the text below it

Diagrams and charts use named colors: `blue`, `green`, `yellow`, `orange`, `brown`, `pink`, `purple` and `grey`. Each one has three variables, for instance `--palette-green-text`, `--palette-green-bg` and `--palette-green-main`. Your theme can add names of its own.

## When a setting has no effect

- `--accent-soft` and `--accent-bg` do not follow `--accent`. Change all three together.
- Variables that start with `--slide-` are read on `.reveal`. Set them there: on `:root`, they do nothing.
- Margins of blocks come from `--flow-space`, `--block-space` and `--heading-space-before`, which usually win over margins your theme writes. Set these variables instead.
- An author asks for larger text on a slide with `:layout{text="lg"}`. This stops working if your theme sets a font size on `.slide-content-pane > article`.
- `--cover-size` and `--title-size` are read on `.reveal`, as the variables that start with `--slide-`.
- Text is aligned left, unlike in reveal.js.
