---
status: proposed
date: 2026-12-10
decision-makers: Lucas Poulain
---

# 0029 A folder holds subfolders for navigation, on two levels, and grants stay on the top-level folder

## Context and problem

How does an instance sort the decks of a folder that grew too large for one page of cards? A deck names its folder in its `project` key ([0001](0001-deck-format-in-the-core.md)), and a deck that names a folder by its slug alone keeps its meaning ([0005](0005-earlier-forms-stay-readable.md)). A grant on a folder opens its decks to an account, and a change of where grants are read changes who reads a deck.

## Considered options

- Grants set on a subfolder, beside those of its top-level folder. Set aside because no need to share a subfolder alone has come up: on 2026-12-10, Lucas asked to start with navigation alone and to come back to grants when the need appears.
- Labels on a deck, several per deck, in place of a tree of folders. Set aside because Lucas asked for a path from the parent to the child, and a label gives a deck no single place in the catalog.
- A subfolder named by a slug unique on the instance, without its parent. Set aside because two folders could not each hold a subfolder of the same name, and the slug alone does not say under which folder a deck sits.

## Decision

A top-level folder holds subfolders, and a subfolder holds decks. The page of a folder shows its subfolders, then its decks. Lucas set two levels on 2026-12-10, and said we may come back to it.

A deck names its folder by its path, `folder` or `folder/subfolder`, in its `project` key, and the command line names it the same way with `--folder`. Each segment of a path is a deck slug. `packages/core/src/deck/folder-path.ts` is the one module that cuts or joins a path, with no limit on the number of segments; the studio refuses a path of more than two segments.

A grant is set on a top-level folder, and opens the decks of its live subfolders. A deck whose path names a subfolder that is not live takes no grant of a folder.

A subfolder goes to the trash with its decks, and a folder with its subfolders and their decks. Lucas set this on 2026-12-10. Restoring a folder puts back its whole subtree, as the restore of a folder already puts back all its decks.

We revise this decision if a subfolder must be shared alone, if a subfolder holds more decks than one screen of cards shows, or if a third level is needed.

## Consequences

- The schema of the database stays as it is: the parent of a folder is read in its path, and a deck that names a folder by its slug stays in that folder.
- Renaming, trashing, restoring and purging a folder write its whole subtree in one transaction.
- A decision on access reads one more row for a deck of a subfolder, and the list of the decks of an account that holds a grant on a folder reads the live folders once more.
- A third level changes the studio alone; a change of the form of a segment needs a new version of the command line, which embeds the core.

## Confirmation

- `test/unit/folder-path.test.ts` checks, in error in the CI, the forms of a path that the core accepts and refuses.
- The tests of the storage ports on SQLite and PGlite check, in error in the CI, the trash, the restore, the purge and the rename of a subtree, and the tests of access check, in error in the CI, that the grant on a subfolder is the one on its top-level folder.
- The reviewer checks by hand that no module but `folder-path.ts` splits or joins a folder path.
