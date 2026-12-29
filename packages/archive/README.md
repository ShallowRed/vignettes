# @vignettes/archive

Reads and writes the archive of a deck, a zip file that holds the deck and its images ([0034](../../docs/decisions/0034-carry-a-deck-and-its-images-in-one-archive.md)). The layout of the archive and the passage from an archive to a deck are in `packages/core/src/deck/archive.ts`; this package encodes the zip through fflate, and runs in a browser and in Node. The command line bundles it, and the studio loads it with `import()` when a person opens or downloads an archive.

```ts
import { readDeckArchive, writeDeckArchive } from '@vignettes/archive'
import { deckArchiveEntries, deckFromArchive, isArchiveProblem } from '@vignettes/core/deck'

const bytes = writeDeckArchive(deckArchiveEntries({ slug, raw, images }))

const read = await readDeckArchive(bytes)
if (!isArchiveProblem(read)) {
  const deck = await deckFromArchive(read.text, read.entries)
}
```

`writeDeckArchive` writes the entries in their order, without folder entries, each dated 1 January 1980, so writing one deck twice gives the same bytes; it stores the images as they are and deflates the text and the description.

`deckFile` chooses the file a download gives for a text of a deck: its archive, or the text alone when it cites no uploaded image, when none of them answers or when they pass the bounds of an archive. `zipWriter` writes a larger zip file entry by entry, such as the one of a whole space.

`readDeckArchive` refuses an archive over `MAX_ARCHIVE_BYTES` before it opens it, then pushes it to fflate by chunks of 16 KiB. It judges each name as the archive writes it, by `deckArchiveLayout`, before the content of the entry decompresses, and stops after the chunk where an entry or the sum of the decompressed bytes passes its bound. fflate decompresses a pushed chunk at once, about 16 MiB at most for a deflated chunk of 16 KiB, so the reading decompresses at most one chunk, about 16 MiB, past a bound. It reads the local headers of the archive, without its central directory. A name that the archive does not mark as UTF-8 is decoded as UTF-8; a name that is not UTF-8 is refused. fflate checks no CRC: `deckFromArchive` refuses an image whose name is not the digest of its bytes, and the text is checked as UTF-8, then by `checkDeck`. A refusal is an `ArchiveProblem` that names its reason.
