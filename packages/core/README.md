# @vignettes/core

What a deck is, without a framework: the dialect contract, the metadata schema, the slide model, deck resolution, the render transforms and the theme tokens. It depends on `zod`, `js-yaml`, `yaml`, `flat` and `slugify`, and runs the same on a client, a server or in a command.

```bash
pnpm add @vignettes/core
```

## Deck resolution

`resolveDeck` is the single answer to "what is the configuration of this deck?". It merges the layers a deck is made of, validates them once through the zod schema, and returns metadata, body and provenance.

```ts
import { resolveDeck } from '@vignettes/core/deck'

const { meta, body, provenance } = await resolveDeck({ raw, preset })
```

## Ports

The core declares the contracts and leaves the implementations to whoever has the I/O.

| port | answers |
|---|---|
| `ContentSource` | where a deck's markdown comes from |
| `ContentWriter` | where an edit is persisted |
| `DraftStore` | the collaborative state of a deck being written |
| `DeckParser` | how markdown becomes slides, by headings or by separators |

## The component contract

`BUILT_IN_COMPONENTS` lists what the render layer ships. `registerDeckComponents` adds to it, which is how an extension module or a tenant declares its own components: the parser then knows whether one takes the whole slide, and the renderer resolves its authoring name. A component declared with an `example` and a `description` is offered by the editor of the studio, in its help, its insert menu and its autocompletion, in the language of the interface. The example gives the attributes and the content the editor inserts, each text the same in every language or given in French and in English (`{ fr, en }`), with `${…}` placeholders; `exampleSource` writes it in the deck syntax.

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

`registerDeckExtension` adds to the format what an extension package declares: its components, which it passes to `registerDeckComponents`, the group an editor lists them under, its media schemes, one key of the frontmatter under the name of the extension, its checks and its block checks. A package calls it in a plugin of the application and in a server plugin, before a deck is read, as `@vignettes/storybook` does with `STORYBOOK_EXTENSION` ([decision 0026](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0026-extensions-add-media-schemes-a-key-and-checks.md)). It throws for a scheme name outside the form `^[a-z][a-z\d-]*$` or that names an address scheme (`https`, `data`, `javascript`…), a scheme that another extension declares, a problem code that another extension or the core declares, a key of the frontmatter of the core, a group of components that another extension or the core declares, and a check of a scheme or a component the extension does not declare.

- A media scheme gives the `src` of `:layout` the form `<scheme>:<id>`. The scheme resolves the id to the address of a frame, from the frontmatter of the deck, and the core keeps that address when `isDeckUrl` takes it as a page and `isRefusedEmbedUrl` lets the page load it. A reference whose scheme no extension declares gives the warning `layout-unknown-scheme`, and the slide has no media. `parseMediaReference` reads a reference, and `mediaReferences` finds the references of a deck with their place in the text.
- The key of the frontmatter joins the schema that `deckMetaSchema()` returns.
- A check receives the references of one scheme and names the addresses it needs read; `deckCheckRequests` gathers them for a deck. The command line reads the addresses, then `deckCheckProblems` gives the problems the checks find, with the severity each check gives its codes. `vignettes check` and `vignettes push` run the checks this way, and add their problems to those of `checkDeck`.
- A block check reads the blocks of one component of the extension, from the text alone: the attributes as the component receives them, and the fenced code of the content, each with its place. `checkDeck` runs it, so a code of severity `error` refuses a publication from the studio too ([decision 0028](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0028-extensions-check-the-content-of-their-blocks.md)). The core leaves out a block that the render may read otherwise, and gives no `code` for a block that holds something else than fenced code.

## Earlier forms

`LEGACY_FORMS` lists the forms of the earlier format that a deck may still hold and that a conversion rewrites into the current format, and `legacyMentions` finds them in a deck with the changes that convert each one. The studio editor marks them and converts them, the content import names the decks that hold one, and the reference of the deck authoring plugin lists them. A change to the format that retires a form adds its entry there, with its reach and the day of the announcement, from which `readUntil` gives the last day the core reads it ([decision 0019](https://github.com/ShallowRed/vignettes/blob/main/docs/decisions/0019-graded-deprecation-of-earlier-forms.md)).

## Entry points

`./deck`, `./render`, `./theme`, `./status`, `./slugify`, `./deck-assets`, `./media`, the rules of an uploaded image and its name, `./digest`, the SHA-256 of a text or of some bytes, `./paths`, the segments of a relative path that stay under the folder it is read in, and `./lifecycle-refusals`, the codes by which the server refuses to change the lifecycle of a deck or to give it a name.
