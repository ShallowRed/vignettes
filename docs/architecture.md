# Architecture

Vignettes is a studio where teams write slide decks in Markdown and publish them. It is a Nuxt application backed by PostgreSQL or SQLite. This page tells you where things are, then what can break without an error.

## Where things are

- `packages/core` defines what a deck is: it reads Markdown, checks it and cuts it into slides. It uses no framework.
- `packages/nuxt` is a Nuxt module that draws decks with reveal.js.
- `layers/studio` is the studio itself, as a Nuxt layer: a catalog of decks, an editor, accounts and access rights, an API and a database.
- The repository root is a small application that extends this layer with its own themes. An organisation can do the same in a repository of its own.
- `site` is the documentation website.
- Other folders in `packages` add components, themes, exports and a command line. Each has a README.

Lint checks which module may import which ([eslint.config.js](../eslint.config.js)). When it rejects an import, its message says where your code should go. Reasons for past choices are in [decisions](decisions/README.md).

## How a deck is stored

A deck is stored as Markdown text and nothing else. The editor, slides and exports all work from that text.

A deck with a mistake in it is still shown whenever possible, but the studio refuses to publish it ([0020](decisions/0020-tolerant-reading-strict-publication.md)).

## What breaks without an error

### Adding a component

Decks are read in four places, so a component that decks can use must be declared in all four:

1. in pages, with a plugin in your component's Nuxt module;
2. on the server, with another plugin in that module;
3. in a separate thread where the server reads decks: `layers/studio/server/reading/register-format.ts`;
4. in the command-line tool: `registerKnownComponents()` in `packages/cli/src/components.ts`.

Start by copying `packages/schemas`.

### Working with spaces

A space is a team's area, with its own decks and members. One server can hold several.

PostgreSQL itself hides rows of other spaces ([0040](decisions/0040-the-database-filters-the-rows-of-a-space.md)). A migration that reads or writes decks must first set `vignettes.space` to the space it works in. Otherwise it sees no rows, changes nothing and ends normally.

The database cannot protect what you keep outside it. Include the space in every cookie, file name or cache entry, or two teams get mixed up.

The server can erase a space deleted more than 30 days ago ([0048](decisions/0048-the-server-erases-the-closed-spaces-itself.md)). The row of the space stays, with a date in `purging_at`. A transaction that adds a row to a space must first call `lockSpace()`, which refuses an erased space, or add a row that names a deck, which the erasure deletes. Otherwise the space keeps a row that nothing removes. Call it before you lock a row of `decks`: in the other order, two transactions can block each other.

Some things exist only for the first space:

- frozen decks, which are fixed copies of a deck;
- decks and images read from files;
- themes published to the bucket;
- a token scripts use to send decks;
- the page `/recette`, with its trial decks and accounts.

### Removing a column or table

This takes two releases: one that stops using it, then one that removes it. During an update, the old version still runs while the new one starts, and it would lose a column it needs. List the second migration in `MIGRATION_STEPS`, in `layers/studio/server/db/migration-steps.ts` ([0044](decisions/0044-a-migration-that-removes-ships-in-its-own-version.md)).

### Running a second server

Run one process only. Documents being edited, and counters that limit repeated attempts, are held in memory. With two servers side by side, two people could edit the same deck without seeing each other, and one would lose their work ([0004](decisions/0004-one-process-per-instance.md)).

### Serving scripts in decks

Decks can contain scripts from their authors. That is why decks can be served from a second domain, where nobody is signed in to the studio: a script in a deck cannot act as its reader there ([0003](decisions/0003-separate-deck-origin.md)).

The editor draws decks too, so it runs on that second domain, in a frame of the edit page ([0049](decisions/0049-the-editor-runs-in-a-frame-of-the-deck-origin.md)). The frame has no session: it asks the edit page for what needs one, through the messages of `layers/studio/shared/editor-frame/messages.ts`. When you add a message, keep in mind that a script of a deck could send it. Draw no deck on a page of the studio.

Decks served from the same address share their cookies, so never treat a cookie there as private to one deck.

Two rules keep a deck from passing for the studio:

- no page of the studio opens in a frame, so a deck cannot place one under a click of its reader. A deck page opens in a frame of its own address, for a deck that embeds another, and the page of the editor opens in the edit page of the studio;
- a slide draws no field, button or dialog, and no element that opens over the whole page. `packages/core/src/deck/refused-markup.ts` lists the refused elements and attributes: the renderer drops them. The editor and the command line warn about those that they recognize on a line, without blocking the publication. A `style`, or an attribute that a component writes in its own, can still let a reader type over a text of the slide (`-webkit-user-modify`): the typed text goes nowhere, and the browser fills nothing in.
