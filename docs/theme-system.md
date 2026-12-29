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
- `extends` names the theme this one builds on; the build checks it. The editor completes the pictograms in the decks of a theme that builds on `dsfr`, directly or through another theme.
- `icons` names, by their Iconify prefix, the icon collections that `:i`, `::Step`, `::Node`, `::Area` and the other components draw in the theme's decks, among the collections the studio bundles: `ri` for [Remix Icon](https://remixicon.com) and `fluent` for [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons). A theme without `icons` takes those of the theme it extends, and a theme whose lineage names none draws no icon. `dsfr` and `minimal` name `ri`. An icon of another collection draws nothing, and the list of problems reports it with `icon-outside-theme`. The editor offers the Remix icons in the decks of a theme whose collections hold `ri`. The build of the themes and `theme:push` refuse an `icons` field that names another collection, and the studio leaves it out of a theme of the content directory ([0033](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0033-a-theme-names-its-icon-collections.md)).
- `aliases` lists other frontmatter names that resolve to this theme. A tenant uses it to point a name already present in its decks to its brand. The build reports an alias that shadows another theme's name.
- `reveal` holds the Reveal options of the theme's decks, which the `reveal:` of a deck overrides.
- `backgrounds` gives the background image of the title slide (`h1`), the sections (`h2`), the content slides (`h3`) and the others (`default`), as a path relative to the theme directory or an absolute URL.
- `brand` gives the bloc marque of the French state that the theme's decks show in the header of their slides: `ministry`, the lines of the official title (`République française` by default), `operator`, the operator's logo as a path relative to the theme directory or an absolute URL, `operatorAlt`, the operator's name, `slides`, `cover` for the title slide (the default) or `all`, and `onDark`, its version on a dark background, `white` (the default) or `color` for the colors on a white plate. A deck's frontmatter `brand` overrides these keys one by one, and `brand: false` removes it. A theme built on `@vignettes/theme-dsfr` draws it; the bloc marque is reserved for the services of the state.
- `entry` is the SCSS entry, `<name>.scss` by default.
- `assets` lists extra directories copied under `public/themes/<name>/`, as `{ "from": "node_modules/...", "to": "fonts", "match": "regex" }`, resolved from the project root.
- `code` is the default code theme of the deck blocks: a name of `CODE_THEMES` (`nuit`, `sombre`, `clair`), or its properties.
- `preview` describes how the catalog draws the card of a deck on this theme, without loading the theme's stylesheet.
- `pptx.font` names the font the PowerPoint export embeds in the file, for a font whose license allows it, such as a font under the SIL Open Font License: `family` is the name the slides give the font, and `src` the path of its regular face, a TrueType, OpenType or WOFF file relative to the theme directory. PowerPoint shows the embedded font on a computer that lacks it; Keynote ignores the embedded font and shows another one. A theme without `pptx.font` gives the slides the name of its font, which the computer that opens the file shows when it has it.

`preview` takes `fontFamily`, `titleColor`, `titleGradient` (a gradient applied to the text of the title), `textColor` and `surface`. Its `fonts` field names the SCSS entry of the card's stylesheet, its font faces and what else the card draws, compiled on its own to `public/themes/<name>/preview-fonts.css`, which the catalog loads; `pkg:@vignettes/theme-dsfr/preview` is the value the DSFR theme uses: it declares the Marianne faces and draws the deck's bloc marque on the card, as the theme does on the slides. `levels` overrides `titleColor`, `titleGradient` and `textColor` for a first slide of another role, and `titleGradient: 'none'` removes the gradient there.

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

Each `<section>` carries the class of its role: `slide-h1` for the title slide, `slide-h2` for a section, `slide-h3` for a content slide. A section is a `##` slide made of its heading and at most one paragraph of 140 characters, besides its notes and its annotations other than `:layout`. A `##` slide with more content is a content slide. The kit gives the skeleton of each role, and the theme its sizes and its colors.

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

The renderer adds `reveal--code-theme` to a deck that has a code theme, and `reveal--code-block` to one whose frontmatter names a `background`, for which it draws the block. With a code theme that a manifest names, the stylesheet of the theme draws it.

A theme reads `--code-size` as a minimum for its own size, and `--code-min-size` as the smallest size of a block: `font-size: max(var(--code-size, 0px), 0.7em, var(--code-min-size))`.

## Tenant themes at runtime

An instance reads the themes of its organisation from its bucket. The person who runs it publishes them from the content directory, and the instance shows them within a minute, without a deployment:

```sh
mise run theme:push -- <name>[,<name>] --apply
```

`--staging` publishes for the staging instance. An instance that shares its bucket with another one reads its themes under a prefix of its own, `NUXT_FROZEN_S3_THEMES_PREFIX`: a theme published without `--staging` is absent there.

A published theme holds the CSS of the theme packages of the checkout it was compiled in, and `compiledWith` in its `tokens.json` names their versions. When they differ from those of the instance, the server writes the gap in its log, and the editor shows it on a deck in that theme. Publish the theme again from the commit the instance runs. So a change to `packages/theme-kit` or `packages/theme-dsfr` is tested on staging by publishing the themes from the branch with `--staging`, and ends, once production runs it, by publishing them from `main`.

`mise run theme:rename -- <from> <to>` renames a theme in every version, draft and snapshot of the decks of an instance, and lists them until `--apply`.

## The fallback theme

A deck without a `theme:` takes the theme that `NUXT_PUBLIC_DEFAULT_THEME` names, `dsfr` in this application. `@vignettes/nuxt` alone falls back to `minimal`. The server ignores a name that matches no theme, and says so in its log at boot.

## Checking a theme

`examples/controle-du-theme.md` is a deck that holds each slide role and each element a theme colors: the title slide, a section, a short and a long content slide, inline code, a list, a table, a quote, a code block, columns, a media on the right, a media taking two thirds of the width on the left, a media at the bottom, an image behind the text on a card, an image behind the text under a veil, a link pinned at the bottom of the section and of these two slides, a Mermaid diagram, a `Diagram` with a colored region and colored nodes, and a `##` slide with content. Write the name of the theme under check in its `theme:`, import it in a local studio, and read every slide, the vertical ones included:

- Sizes: 1280 × 720 and 1920 × 1080, then 390 pixels wide. Under 435 pixels, reveal.js switches to its scroll view: the slides follow one another, each scaled to the width of the screen, so the body text measures a few pixels whatever the theme. Each section keeps its surface edge to edge.
- Contrast: 4.5:1 or more between a text and its surface, 3:1 for a text of 24 pixels or more, or of 18.5 pixels or more in bold (RGAA, criterion 3.2). The pairs are `--text-title`, `--text-default` and `--text-mention` on `--surface`; `--accent` on `--surface` for the links and on `--accent-bg` for the inline code of the base skin; `--accent-strong` on `--accent-soft` for an emphasized diagram node; each `--palette-<name>-text` on `--surface` and on its `--palette-<name>-bg`; `--on-contrast` on `--surface-contrast`; the title, the text and the links of a section on its surface.
- Inline code: an inline box with a padding and a background. At the end of a line, the browser can break a segment at a space it holds: the background stops at the end of the line and starts again on the next one without its padding. Read the three long segments of the long content slide at each width.
- Diagrams: Mermaid fills its boxes with `--accent-bg`, outlines them with `--accent` and writes their labels in `--on-surface-title`; its lines take the `--text-mention` of the slide, its free text the `--text-default` of the slide, and it measures its labels with the font of the slide. In a sequence, the messages, their arrows and the badges of their numbers take the `--text-default` of the slide, the conditions of the loops and the names under a figure its `--text-title`. A number takes `--surface` on its badge, or `--surface-contrast` on a slide that sets its own `--text-default`, such as an image under a veil; the outlines of the participants, the lifelines and the frames of the loops and of the groups take the `--text-mention` of such a slide. The enlarged view of a diagram has a white background: it is drawn there in the colors of `--surface`, whatever the slide. The last slide has a `##` heading and a diagram: it takes the surface of a content slide. The renderer scales a diagram down to the width of its column, and its height follows: a wide font scales a wide diagram down further, and a tall diagram can reach the navigation arrows.
- The PDF export prints the section surfaces.

## Troubleshooting

- The stylesheet of a theme answers 404: run `pnpm build:themes`, or `theme:push` for an instance.
- The studio reports an unknown theme: the name is neither a directory with a manifest nor an alias of one.
- `assets "node_modules/..." not found`: install the dependencies, which hold the DSFR fonts.
