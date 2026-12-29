---
status: accepted
date: 2026-12-14
decision-makers: Lucas Poulain
---

# 0034 A deck and its images travel in one archive

## Context and problem

How does a deck travel with its images between the studio, the command line and a page that writes a deck in the browser without a server? A deck cites its images by `/media/<name>` on an instance and by `media/<name>` in the folder that `vignettes pull` writes, and a person downloads, sends and opens one file. An archive comes from anyone: its reading has to bound what it decompresses, and judge the names as written in it.

## Considered options

- `jszip` for the archive, which the PowerPoint export already imports. Set aside by Lucas on 2026-12-14 for `fflate`: `jszip` normalises the names it reads, so two entries of the same normalised name replace each other, and it compares the declared size with the real size only after it has decompressed the whole entry. `jszip` stays with the PowerPoint export, whose libraries import it themselves.
- `vignettes pull` writing an archive. Set aside by Lucas on 2026-12-14: the folder that `pull` writes keeps the state file that detects conflicts, and an author edits its files in place.
- A reading that refuses the entries a person adds when they compress the folder again by hand. Set aside by Lucas on 2026-12-14: an author who unzips an archive, edits it and zips it again in the Finder gets a root folder, `__MACOSX/` and `.DS_Store` files.
- An archive without the digest of the version it was downloaded from. Set aside by Lucas on 2026-12-14: `vignettes push` of an archive downloaded from the studio would then always stop on the published version, and `--force` would also overwrite a draft that `push` did not send.

## Decision

The archive of a deck is a zip file that holds at its root one `<slug>.md`, the description `vignettes.json` and, when the deck has images, a `media/` folder with each image under its media name, which `mediaName` makes from the SHA-256 of its bytes and the extension of its type. The text cites each image by `media/<name>`. `vignettes.json` holds `format`, 1 for this layout, and, for an archive downloaded from an instance, `origin`: the origin of the instance, the id of the space when it is not the first one, the slug, and the digests of the published version and of the draft, in the form of a base of the state file of the command line.

`packages/core/src/deck/archive.ts` holds the layout and the passage from an archive to a deck, for every reader and writer. `@vignettes/archive` (`packages/archive`) encodes and decodes the zip through `fflate`, and is the one module that imports it. We hold `fflate` as a trial, for its decompression by chunks and the names it gives as written. We revise it if it adds too much weight to the studio or the command line, or if it refuses archives that a person wrote by hand without fault; we read these signs once the page that writes a deck in the browser without a server reads archives. Reading an archive refuses a file over 100 MiB before opening it, and stops decompressing as soon as an entry or the sum of the decompressed bytes passes its bound, whatever size the entry declares. It judges each name as written, before decompressing its content, and refuses an unknown entry, a name that leaves the root, a duplicate, an unknown `format`, and an image whose name is not the digest of its bytes. It ignores the entries of `__MACOSX/`, the `.DS_Store` files and one root folder that holds every other entry, as a person who compresses the folder again by hand writes them. Writing gives one form.

`vignettes push` and `vignettes check` accept an archive. `push` of an archive reads and writes no state file: its base is the `origin` of the archive when it names the instance, the space and the slug that `push` targets. The studio creates a deck from an archive in its creation window, and downloads the archive of a deck that has images.

## Consequences

- A deck and its images travel as one file between the studio, the command line and a page that writes a deck in the browser without a server; a person who downloads a deck with images gets an archive, and a `.md` file for a deck without images.
- An archive downloaded from the studio, edited, then sent by `vignettes push` to the same deck passes without `--force` while nobody has published since.
- A change to the layout is a version 2 of the format, which the readers of version 1 refuse.
- An archive that holds an image over 10 MiB or an extra file is refused as a whole, where a folder reports `image-too-large` or ignores the file.
- The command line ships `fflate` as a dependency of its published package.

## Confirmation

- `eslint.config.js`, in error in the CI: `fflate` is imported in `packages/archive/src` alone, and `jszip` in `packages/pptx/src`, three tests of the PowerPoint export and the test of the archive of a space.
- The unit tests of the layout, of the reading of hand-written archives and of `push` and `check` of an archive, in error in the CI.
- The end-to-end tests of the studio that create a deck from an archive and download one, in error in the CI.
