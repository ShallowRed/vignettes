# vignettes

[Vignettes](https://vignettes.io) is an open source studio where teams write slide decks in Markdown and publish them. This package is its command line: it checks a deck, written in a Markdown file, and publishes it in a studio.

It runs on macOS or Linux, with Node 22 or later.

```bash
npx vignettes check talk.md
npx vignettes login --instance https://app.vignettes.io
npx vignettes push talk.md
```

`check` finds mistakes, `login` connects you to your studio, and `push` publishes the deck there.

For everything else, read the [full documentation](https://github.com/ShallowRed/vignettes/blob/main/packages/cli/README.md).
