# @vignettes/core

The deck format of Vignettes, without a framework: the frontmatter schema, the slide boundaries, the component contract, the checks, the render transforms and the theme tokens. It runs the same in a browser, on a server and in a command.

## Deck resolution

`resolveDeck` answers what the configuration of a deck is. It merges the layers of a deck, validates them once, and returns the metadata, the body and the origin of each value.

```ts
import { resolveDeck } from '@vignettes/core/deck'

const { meta, body, provenance } = await resolveDeck({ raw, preset })
```

The package declares four ports, which the host implements: `ContentSource`, where the Markdown of a deck comes from, `ContentWriter`, where an edit goes, `DraftStore`, the collaborative state of a draft, and `DeckParser`, how Markdown becomes slides.

## The component contract

`BUILT_IN_COMPONENTS` lists the components of the render module, and `registerDeckComponents` adds those of an extension or of an application. The editor of the studio offers a component that has an `example` and a `description`. The example gives the attributes and the content to insert, in one text or in French and English (`{ fr, en }`), with `${…}` placeholders.

```ts
import { registerDeckComponents } from '@vignettes/core/deck'

registerDeckComponents([
  {
    name: 'Scheme',
    aliases: ['scheme'],
    example: { content: [{ name: 'Step', attributes: { title: { fr: 'Étape', en: 'Step' } } }] },
    description: { fr: 'Étapes reliées par des flèches', en: 'Steps linked by arrows' },
  },
  { name: 'Step', aliases: ['step'] },
])
```

## Extensions

`registerDeckExtension` adds to the format what an extension package declares: its components, which it passes to `registerDeckComponents`, the group an editor lists them under, its media schemes, one key of the frontmatter under the name of the extension, its checks and its block checks. A package calls it in a plugin of the application and in a server plugin, before a deck is read, as `@vignettes/storybook` does with `STORYBOOK_EXTENSION` ([decision 0026](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0026-extensions-add-media-schemes-a-key-and-checks.md)). It throws for a name that the core or another extension already declares, and for a check of a scheme or a component that the extension does not declare.

- A media scheme gives the `src` of `:layout` the form `<scheme>:<id>`. The scheme resolves the id to the address of a frame, from the frontmatter of the deck, and the core keeps that address when `isDeckUrl` takes it as a page and `isRefusedEmbedUrl` lets the page load it. A reference whose scheme no extension declares gives the warning `layout-unknown-scheme`, and the slide has no media. `parseMediaReference` reads a reference, and `mediaReferences` finds the references of a deck with their place in the text.
- The key of the frontmatter joins the schema that `deckMetaSchema()` returns.
- A check receives the references of one scheme and names the addresses it needs read; `deckCheckRequests` gathers them for a deck. The command line reads the addresses, then `deckCheckProblems` gives the problems the checks find, with the severity each check gives its codes. `vignettes check` and `vignettes push` run the checks this way, and add their problems to those of `checkDeck`.
- A block check reads the blocks of one component of the extension, from the text alone: the attributes as the component receives them, and the fenced code of the content, each with its place. `checkDeck` runs it, so a code of severity `error` refuses a publication from the studio too ([decision 0028](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0028-extensions-check-the-content-of-their-blocks.md)). The core leaves out a block that the render may read otherwise, and gives no `code` for a block that holds something else than fenced code.

## Earlier forms

`LEGACY_FORMS` lists the forms of the earlier format that a deck may still hold and that a conversion rewrites into the current format, and `legacyMentions` finds them in a deck with the changes that convert each one. The studio editor marks them and converts them, the content import names the decks that hold one, and the reference of the deck authoring plugin lists them. A change to the format that retires a form adds its entry there, with its reach and the day of the announcement, from which `readUntil` gives the last day the core reads it ([decision 0019](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0019-graded-deprecation-of-earlier-forms.md)).

## Entry points

`./deck`, `./render`, `./theme`, `./status`, `./slugify`, `./deck-assets`, `./media`, the rules of an uploaded image and its name, `./digest`, the SHA-256 of a text or of some bytes, `./paths`, the segments of a relative path that stay under the folder it is read in, and `./lifecycle-refusals`, the codes by which the server refuses to change the lifecycle of a deck or to give it a name.
