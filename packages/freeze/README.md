# @vignettes/freeze

Makes a frozen copy of a deck: static files that need neither server nor database.

[`scripts/freeze.ts`](../../scripts/freeze.ts) calls this package. To freeze a deck, see [operations](../../docs/operations.md#freezing-a-deck). For the reasons, see [decision 0027](../../docs/decisions/0027-freezing-a-deck-in-two-gestures.md).

## What a copy holds

- the deck's page and its theme
- images of the content folder (see [operations](../../docs/operations.md#decks-and-themes-sent-from-files))
- the Markdown it comes from
- a built Storybook, if you give one

Images uploaded in the studio are not copied. Their addresses start with `/media/…`, and the page still asks the studio for them.

## Before you change it

- The page is built from the deck in the database. Markdown passed as `raw` serves only to find images and to keep a trace: changing it does not change the slides.
- The page has no application script, only reveal.js. A component that draws itself in the browser, in `onMounted`, stays as the server rendered it.
