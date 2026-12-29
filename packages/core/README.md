# @vignettes/core

Everything that defines a deck, a set of slides written in Markdown: reading the file, checking it, declaring components. It is plain TypeScript and runs in a browser, on a server and in a terminal. It is not on npm.

## Read a deck

```ts
import { checkDeck, resolveDeck } from '@vignettes/core/deck'

const { meta, body } = resolveDeck({ stub: markdown })
const problems = checkDeck(markdown)
```

- `meta`: settings at the top of the file
- `body`: text after them
- `problems`: what the editor and the command line show

## Declare a component

```ts
import { registerDeckComponents } from '@vignettes/core/deck'

registerDeckComponents([{
  name: 'Timeline',
  description: { fr: 'Frise chronologique', en: 'Timeline' },
  example: { content: [{ fr: 'Texte', en: 'Text' }] },
}])
```

The editor offers a component only if it has both `description` and `example`.

Check that the name is free: a name already taken is replaced without a message.

Declare the component in [every place that reads decks](https://github.com/ShallowRed/vignettes/blob/main/docs/architecture.md#adding-a-component). Where it is missing, `npx vignettes check` or the studio calls it unknown.

## Extensions

An extension is a package that adds more than components. It calls `registerDeckExtension`. To write one, copy [the Storybook extension](https://github.com/ShallowRed/vignettes/blob/main/packages/storybook/src/extension.ts).

An extension can add:

- components, and their group in the editor menu
- a form of address, such as `story:<id>`, for an image or a page beside the text
- one key at the top of the deck, such as `storybook`
- `checks`, which read addresses on the web: only the command line runs them
- `blockChecks`, which read the text of a component: the studio runs them too, and an error blocks publishing

Decisions give the reasons: [media addresses, a key and checks](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0026-extensions-add-media-schemes-a-key-and-checks.md), and [checks on the text of components](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0028-extensions-check-the-content-of-their-blocks.md).
