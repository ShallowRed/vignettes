# @vignettes/typographie

Fixes French typography on screen: it puts a narrow space before `:`, `;`, `?` and `!`, and inside « ». Saved text stays as it was typed.

`@vignettes/nuxt` applies it to decks in French, and to decks that give no language.

All rules are in [`src/french-typography.ts`](src/french-typography.ts). Code and web addresses are left alone.

## Surprises

- `--` becomes a dash (–) and `---` a long dash (—). An option such as `--force` written outside code shows as –force.
- `<<` and `>>` become « and », but straight quotes `"` stay straight.
- Numbers, € and % get no space.
