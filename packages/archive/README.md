# @vignettes/archive

Reads and writes a deck with its images as one zip file. The studio, the public trial page of the website and the command line all use it.

A zip contains:

- `<slug>.md`: the deck
- `vignettes.json`: where the deck comes from
- `media/`: images

The studio also writes every deck of a space into one larger zip. Nothing here reads that one back: `readDeckArchive` opens a single deck.

## What a zip may contain

This package only handles the zip. What it may contain is decided in [`archive.ts`](../core/src/deck/archive.ts), in the package `core`. The reasons are in [decision 0034](../../docs/decisions/0034-carry-a-deck-and-its-images-in-one-archive.md).

## Keep checks during reading

A zip can come from anyone. Names and sizes are checked while reading, before everything is unpacked. Keep it that way.

## Zips edited by hand

Someone may unpack a zip, edit the text and zip it again: that works.

Adding a file or changing an image makes the whole zip refused, since an image's name is computed from its content.
