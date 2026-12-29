# @vignettes/theme-dsfr

A [Vignettes](https://vignettes.io) theme that follows the [DSFR](https://www.systeme-de-design.gouv.fr), the design system of the French state, with its colors, its text sizes and its font, Marianne.

This is not an official product of the French state. The logo of the state, called bloc marque, is reserved for its services.

To build your own theme from this one, follow the [tutorial](https://vignettes.io/en/docs/themes/your-team-theme).

## Change a color

```scss
@use 'pkg:@vignettes/theme-dsfr/variables' with (
  $dsfr-blue-france-main-525: #6a1b9a
);
@use 'pkg:@vignettes/theme-dsfr';
```

Keep this order, and set variables in `with`. A variable set in any other way is ignored without a message, or changes one color and leaves those computed from it.

- [All variables](https://github.com/ShallowRed/vignettes/blob/main/packages/theme-dsfr/_variables.scss)
- [Color names for diagrams](https://vignettes.io/en/docs/themes/dsfr-theme), such as `green-emeraude`

This package leaves the background of title and section slides to your theme: copy it from [`dsfr.scss`](https://github.com/ShallowRed/vignettes/blob/main/themes/dsfr/dsfr.scss).

## Bloc marque

Write `brand` at the top of a deck, or in `theme.json` for all decks of a theme:

```yaml
brand:
  ministry: [Ministère, de l'Intérieur]
  operator: /images/operator.svg
  operatorAlt: Name of the operator
  slides: all
  onDark: color
```

- `ministry`: name of the ministry, one item per line. If left out, `République française`.
- `operator`, `operatorAlt`: logo of an operator, shown beside the bloc marque, and its text for screen readers.
- `slides`: `cover` for the title slide only (default), or `all`.
- `onDark`: on a dark background, `white` for a white logo (default), or `color` for a color logo on a white plate.

To remove the bloc marque from a deck, write `brand: false` in it.

With a theme that is not built on this package, `brand` shows nothing, and nothing reports it.
