# Theme system

A theme is a folder with a `theme.json` file, called its manifest, a Sass file and an optional `assets/` folder; a deck chooses it by name with `theme:` at the top of its Markdown.

## Manifest

Only `name` is required.

- `name`: same as the folder name.
- `extends`: the theme this one is based on. It brings no style: import that theme's styles with `@use` in your Sass file. It only passes on icons and, when you extend `dsfr`, makes the editor offer its pictograms.
- `aliases`: other names a deck can use for this theme.
- `icons`: icon collections decks may use, `ri` (Remix Icon) and `fluent` (Fluent UI System Icons). An icon from another collection is not drawn.
- `reveal`: reveal.js options. A deck can override them.
- `backgrounds`: a background image for title slides (`h1`), section slides (`h2`), content slides (`h3`) and all others (`default`). Each is a path in your theme folder or a URL.
- `code`: colors of code blocks: `nuit`, `sombre` or `clair`, or one of them with changes, `{ "theme": "sombre", "string": "#FFD700" }`.
- `preview`: font and colors of a deck's card in the catalog, the page that lists decks. The catalog does not load your stylesheet, so repeat them here: `fontFamily`, `titleColor`, `titleGradient`, `textColor`, `surface`. `fonts` names a Sass file with your font faces. `levels` gives other title and text colors when a deck does not start with a title slide.
- `pptx`: a font to embed in PowerPoint exports, if its license allows it: `{ "font": { "family": "Quicksand", "src": "assets/fonts/Quicksand-Regular.ttf" } }`.
- `brand`: logo block of the French state, for its services only, described in the [DSFR theme](https://github.com/ShallowRed/vignettes/blob/main/packages/theme-dsfr/README.md).
- `entry`: your Sass file, `<name>.scss` by default.
- `assets`: more folders to copy, as `{ "from": "node_modules/…", "to": "fonts", "match": "regex" }`.

## Slides by role

A slide has the class `slide-h1` (title), `slide-h2` (section) or `slide-h3` (content).

To fill the whole screen with a color, set it on reveal.js's background layer. On the slide itself, the color stops at the slide's edges.

```scss
.reveal .slide-background.slide-h2 { background-color: #1212ff; }
```

Do not name a parent of that layer in your selector: printing and the phone view move it, and your rule would stop applying.

When a section has slides below it, reveal.js wraps them all in one element with class `stack-h2`. `slide-h2` is only the section's own slide.

### Background images

A deck can set its own `backgrounds`. It then replaces all of the theme's images, even for kinds of slides it does not mention. `backgrounds: {}` removes them all.

## Code size

Deck authors can enlarge code text. If your theme sets its own font size for code, that stops working unless it reads these variables:

```scss
font-size: max(var(--code-size, 0px), 0.7em, var(--code-min-size));
```

## Checking a theme

While your local studio runs, saving a `.scss` file reloads the page. After a change to `theme.json`, restart the studio.

Open the test deck [`examples/controle-du-theme.md`](https://github.com/ShallowRed/vignettes/blob/main/examples/controle-du-theme.md) with your theme. It has every kind of slide and every element a theme colors.

Check contrast for these pairs:

- `--text-title`, `--text-default`, `--text-mention` and `--accent` on `--surface`
- `--accent` on `--accent-bg` (code inside a sentence)
- `--accent-strong` on `--accent-soft` (highlighted box of a diagram)
- each `--palette-<color>-text` on `--surface` and on its `--palette-<color>-bg`
- `--on-contrast` on `--surface-contrast` (dark sections)

## Updating a published theme

A published theme contains a copy of styles from two base packages, `@vignettes/theme-kit` and `@vignettes/theme-dsfr`. When these change, publish your theme again.
