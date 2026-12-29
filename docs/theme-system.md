# Theme system

A theme is a directory with a `theme.json` manifest, an SCSS entry and an optional `assets/` folder. The build compiles it to `public/themes/<name>.css` and copies its assets to `public/themes/<name>/`. A deck names its theme in `theme:`.

## Layers

- [`@vignettes/theme-kit`](https://github.com/ShallowRed/vignettes/blob/main/packages/theme-kit/README.md) is the base of every theme: the tokens that the components read, the slide skeleton, the media layouts and the patches of Reveal.
- [`@vignettes/theme-dsfr`](https://github.com/ShallowRed/vignettes/blob/main/packages/theme-dsfr/README.md) is the French state design system on that base, without a brand: palette, Marianne typography, light surfaces. It leaves the surface of each slide role to the theme that extends it.
- The themes of the application, `dsfr` and `minimal`, are in `themes/<name>/`, and those of an organisation in `themes/<name>/` of the content directory (`NUXT_CONTENT_DIR`, `presentations/` by default).

## Manifest

```json
{
  "name": "brand",
  "extends": "dsfr",
  "aliases": [],
  "reveal": { "slideNumber": true, "width": 1200, "height": 800 },
  "backgrounds": {
    "h1": "assets/slide-contrast.png",
    "h2": "assets/slide-contrast.png",
    "h3": "assets/slide-subtle.png"
  }
}
```

- `name` equals the directory name. A deck names the theme with it in `theme:`, and the stylesheet is `/themes/<name>.css`.
- `extends` names the theme this one builds on.
- `icons` names the icon collections that the theme's decks draw, by their Iconify prefix: `ri` for [Remix Icon](https://remixicon.com) and `fluent` for [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons) ([0033](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0033-a-theme-names-its-icon-collections.md)). A theme without `icons` takes those of the theme it extends. An icon of another collection draws nothing, and the list of problems reports it with `icon-outside-theme`.
- `aliases` lists other frontmatter names that resolve to this theme.
- `reveal` holds the Reveal options of the theme's decks, which the `reveal:` of a deck overrides.
- `backgrounds` gives the background image of the title slide (`h1`), the sections (`h2`), the content slides (`h3`) and the others (`default`), as a path relative to the theme directory or an absolute URL.
- `brand` gives the bloc marque of the French state, reserved for its services, which the [DSFR theme](https://github.com/ShallowRed/vignettes/blob/main/packages/theme-dsfr/README.md) draws and describes.
- `entry` is the SCSS entry, `<name>.scss` by default.
- `assets` lists extra directories copied under `public/themes/<name>/`, as `{ "from": "node_modules/...", "to": "fonts", "match": "regex" }`, resolved from the project root.
- `code` is the default code theme of the deck blocks: a name of `CODE_THEMES` (`nuit`, `sombre`, `clair`), or its properties.
- `preview` describes how the catalog draws the card of a deck on this theme, without loading the theme's stylesheet.
- `pptx.font` names the font the PowerPoint export embeds, for a font whose license allows it: `family` is the name the slides give it, and `src` the path of its regular face, a TrueType, OpenType or WOFF file relative to the theme directory. Keynote ignores an embedded font.

`preview` takes `fontFamily`, `titleColor`, `titleGradient`, `textColor` and `surface`. `fonts` names an SCSS entry with the font faces of the card, `pkg:@vignettes/theme-dsfr/preview` for the DSFR ones. `levels` overrides the title and the text for a first slide of another role, and `titleGradient: 'none'` removes the gradient there.

```json
{
  "preview": {
    "fontFamily": "Marianne, Arial, sans-serif",
    "fonts": "pkg:@vignettes/theme-dsfr/preview",
    "titleColor": "#000091",
    "textColor": "#3a3a3a",
    "surface": "#ffffff"
  }
}
```

```json
{
  "pptx": {
    "font": { "family": "Quicksand", "src": "assets/fonts/Quicksand-Regular.ttf" }
  }
}
```

## Writing a theme

A brand on the DSFR base:

```scss
// presentations/themes/mybrand/mybrand.scss
@use 'pkg:@vignettes/theme-dsfr/variables' as *;
@use 'pkg:@vignettes/theme-dsfr';

.reveal h1 { color: #0000cc; }
.reveal section.slide-h2 h2 { color: var(--dsfr-grey-950) !important; }
```

A theme made of tokens, with the base skin of the kit and the DSFR sizes:

```scss
@use 'pkg:@vignettes/theme-kit';
@use 'pkg:@vignettes/theme-kit/base';
@use 'pkg:@vignettes/theme-kit/presets/layout';

:root {
  --accent: #c2410c;
  --surface: #fffdf9;
  // the other tokens of the contract
}
```

`examples/themes/exemple-sombre` and `examples/themes/exemple-marque` are two complete themes of this kind, and the second one also paints its section slides. A theme that draws everything itself uses `pkg:@vignettes/theme-kit` alone.

The components read the tokens of the [token contract](https://github.com/ShallowRed/vignettes/blob/main/packages/theme-kit/README.md#the-token-contract) and no other property, so a theme sets these first.

`pnpm build:themes` compiles every theme, and `pnpm build:theme <name>` one of them. The development server recompiles a theme when one of its files or a file of `packages/` changes, and reloads the page.

## Slides by role

Each `<section>` carries the class of its role: `slide-h1` for the title slide, `slide-h2` for a section, `slide-h3` for a content slide. The [README of `@vignettes/nuxt`](https://github.com/ShallowRed/vignettes/blob/main/packages/nuxt/README.md#slides) says what makes a section. The kit gives the skeleton of each role, and the theme its sizes and its colors.

A section that holds vertical slides is wrapped in the stack of Reveal, which carries `stack-h1` or `stack-h2` and no `slide-` class. A rule written for `section.slide-h2` therefore styles the divider alone, and `stack-h2` the wrapper.

### Flat surfaces

Paint a flat color on the background layer of Reveal, whose elements copy the classes of their slide and fill the screen:

```scss
.reveal .slide-background.slide-h2 { background-color: #1212ff; }
```

Reveal reads that color, and marks a dark slide `has-dark-background`, which lightens its controls. A color painted on the section itself stops at the edges of the slide. Leave the parent of the layer out of the selector, since the print view and the scroll view move the layer.

### Background images

The image behind a slide comes from the first of these that gives one:

1. the image of `:layout{media="behind"}` on the slide;
2. the annotation `:slide-background{image="…"}` of the slide;
3. the `backgrounds` of the frontmatter, by role: `h1`, `h2`, `h3`, and `default` for a role without its own;
4. the `backgrounds` of the manifest.

```markdown
---
title: My deck
backgrounds:
  h1: /backgrounds/title.jpg
---

# Title

---

## A section
:slide-background{image="/backgrounds/section.jpg"}
```

A role that the frontmatter leaves out has no image from the theme once `backgrounds` is set, and `backgrounds: {}` removes them all. The path `/backgrounds/<file>` reads `assets/backgrounds/` of the content directory.

## The code theme of a deck

A deck sets the colors of its code blocks in its frontmatter (`code: sombre`, or `code: { theme: sombre, string: '#FFD700' }`), else its theme does with `code` in its manifest, else the tokens keep the colors of the highlighter. A role that a code theme leaves out keeps those colors too.

- `nuit` sets the colors of github-dark on `--code-surface-dark`.
- `sombre` has a dark palette of its own.
- `clair` sets a block of `--code-surface` with the text and accent tokens of the theme. It suits a light theme: under `dsfr` and the defaults of the kit, each tone has a contrast of 4.5:1 or more. Check that contrast in a theme that changes these tokens, and name `nuit` or `sombre` in a dark theme.

A theme reads `--code-size` as a minimum for its own size, and `--code-min-size` as the smallest size of a block: `font-size: max(var(--code-size, 0px), 0.7em, var(--code-min-size))`.

## Tenant themes at runtime

An instance reads the themes of its organisation from its bucket. The person who runs it publishes them from the content directory, and the instance shows them within a minute, without a deployment:

```sh
mise run theme:push -- <name>[,<name>] --apply
```

`--staging` publishes for the staging instance. An instance that shares its bucket with another one reads its themes under a prefix of its own, `NUXT_FROZEN_S3_THEMES_PREFIX`: a theme published without `--staging` is absent there.

A published theme holds the CSS of the theme packages of the checkout it was compiled in. After a change to `packages/theme-kit` or `packages/theme-dsfr`, publish the themes again: with `--staging` from the branch to try it, then from `main` once production runs it. The editor flags a deck whose theme was compiled with other packages than the instance's.

## The fallback theme

A deck without a `theme:` takes the theme that `NUXT_PUBLIC_DEFAULT_THEME` names, `dsfr` in this application. `@vignettes/nuxt` alone falls back to `minimal`.

## Checking a theme

`examples/controle-du-theme.md` is a deck that holds each slide role and each element a theme colors. Write the name of the theme in its `theme:`, import it in a local studio, and read every slide, the vertical ones included:

- Sizes: 1280 × 720 and 1920 × 1080, then 390 pixels wide, where reveal.js scrolls and scales each slide to the width of the screen. Each section keeps its surface edge to edge.
- Contrast: 4.5:1 or more between a text and its surface, 3:1 for a text of 24 pixels or more, or of 18.5 pixels or more in bold (RGAA, criterion 3.2):
  - `--text-title`, `--text-default`, `--text-mention` and `--accent` on `--surface`;
  - `--accent` on `--accent-bg`, for the inline code of the base skin;
  - `--accent-strong` on `--accent-soft`, for an emphasized diagram node;
  - each `--palette-<name>-text` on `--surface` and on its `--palette-<name>-bg`;
  - `--on-contrast` on `--surface-contrast`, and the texts of a section on its surface.
- Inline code: at the end of a line, the browser can break it, and its background starts again on the next line without its padding. Read the three long segments of the long content slide at each width.
- Diagrams: Mermaid fills its boxes with `--accent-bg`, outlines them with `--accent` and writes their labels in `--on-surface-title`. Its lines take the `--text-mention` of the slide, and its free text the `--text-default`. The enlarged view has a white background, whatever the slide. A diagram scales down to the width of its column, so a wide font makes it smaller.
- The PDF export prints the section surfaces.

## Troubleshooting

- The stylesheet of a theme answers 404: run `pnpm build:themes`, or `theme:push` for an instance.
- The studio reports an unknown theme: the name is neither a directory with a manifest nor an alias of one.
- `assets "node_modules/..." not found`: install the dependencies, which hold the DSFR fonts.
