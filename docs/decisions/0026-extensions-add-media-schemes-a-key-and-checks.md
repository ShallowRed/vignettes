---
status: accepted
date: 2026-12-06
decision-makers: Lucas Poulain
---

# 0026 An extension package adds to the deck format its media schemes, its frontmatter key and its checks

## Context and problem

Which part of the deck format does the core define, and which part does an extension package such as `@vignettes/storybook` bring? The core defines the format once for every reader of a deck ([0001](0001-deck-format-in-the-core.md)), runs the same on a client, a server and in the command line, and does no I/O. A deck moves between instances that register different extensions ([0021](0021-common-components-and-three-kinds-of-extension.md)), and checking what a deck cites from an external system, such as the stories of a Storybook, means reading that system over the network.

## Considered options

- The story as a concept of the core format: the `story` attribute of `:layout`, the `storybook` key of the frontmatter and the address of the frame defined in `packages/core`, as [issue 23](https://github.com/ShallowRed/vignettes/issues/23) describes them. Set aside because the core would hold the concept of one tool, and each tool of the same kind would add its own concept there. Lucas, while framing the project: « J'ai un doute sur le fait d'embarquer le concept de story directement dans le cœur. »
- The `story` attribute of `:layout` kept as it is written, declared by `@vignettes/storybook`: no deck changes, but the core would let an extension add attributes to `:layout`, and each attribute would be a second way to name the media of a slide beside `src`.
- A media reference, `src="story:<id>"`, with `:layout{story=…}` read as an earlier form for 12 months and then migrated ([0019](0019-graded-deprecation-of-earlier-forms.md)): one attribute names the media of a slide, whatever the extension, at the cost of a migration of the decks.

## Decision

This decision amends 0001 and 0021: the core defines the format and the mechanism by which an extension package completes it, and an extension package declares to the core its media schemes, one key of the frontmatter and its checks, beside its components and their group in the menus of an editor. [0028](0028-extensions-check-the-content-of-their-blocks.md) adds the checks of the content of its blocks.

A package declares them with `registerDeckExtension` of `packages/core/src/deck/extensions.ts`:

- a media scheme gives the `src` of `:layout` the form `<scheme>:<id>`; the extension resolves the id to the address of a frame, and the core keeps that address when `isDeckUrl` takes it as a page and `isRefusedEmbedUrl` lets the page load it;
- the group of its components in the menus of an editor has a name, a label, an icon and the group of the core it follows (Lucas chose the group declared by the extension on 2026-12-06); the components of a group declared with `media: true` count as media of the slide;
- the key of the frontmatter sits at the root, under the name of the extension ([0006](0006-adapter-keys-under-their-adapter.md));
- a check receives the references of its scheme and names the addresses to read; the command line reads them, and the check turns what was read into problems, with the severity it gives each of its codes. `vignettes check` and `vignettes push` run the checks, and `push` runs them before its first request to the instance.

A reference whose scheme no registered extension declares is the warning `layout-unknown-scheme`, and its slide shows no media. To the question whether a media that will not show warns or blocks the publication, Lucas answered « Avertissement » on 2026-12-04: such a reference and a story that the Storybook of the deck does not list (`story-unknown`) are warnings, like a component that the instance does not register ([0020](0020-tolerant-reading-strict-publication.md)).

The story of a Storybook is an extension: Lucas decided « Story dans l'extension » and « Adresse story: » on 2026-12-03. `@vignettes/storybook` registers `STORYBOOK_EXTENSION`, with the scheme `story`, the key `storybook`, the components `StoryFrame` and `Screens`, and the check of the stories. An author writes `:layout{src="story:<id>"}`. `:layout{story=<id>}` is an earlier form of wide reach, which the core reads until 2027-12-04 ([0019](0019-graded-deprecation-of-earlier-forms.md)).

## Consequences

- The core reads the media references, the key and the checks of every extension through the same functions, and names no tool outside two places that `test/unit/core-story-free.test.ts` lists: the helpers of the freeze, which [issue 40](https://github.com/ShallowRed/vignettes/issues/40) rewrites, and the reading of the earlier form `:layout{story=…}`. In return, each process fills the register of the extensions when it starts: the Nuxt plugin and the Nitro plugin of each package, `registerKnownComponents` of the command line, and the scripts that read decks. A reader that runs before the register is filled sees the warning `layout-unknown-scheme`.
- A deck that cites a story renders on an instance without `@vignettes/storybook`, with the warning, and its slide shows no story.
- The checks that read an address run in `vignettes check` and `vignettes push`. The editor and the publication by the server read no external address.
- Before 2027-12-04, a data migration converts `:layout{story=…}` in the drafts and the published versions of each instance, through `ContentRewrites`, as 0019 requires for a form of wide reach.
- When we add an extension, we choose the severity of each code of its checks, which decides whether it blocks a publication by `vignettes push`.

We revise this decision if an extension needs a media that a frame cannot show, or if the stories need a check before a publication from the studio, which reads no external address.

## Confirmation

- `test/unit/core-story-free.test.ts` fails when a file of `packages/core/src` names the story or Storybook outside the lines it lists with their reason, in error in the CI.
- `test/unit/deck-extensions.test.ts` checks the register, its refusals, the reading of a reference and the filter of a resolved address; `test/unit/story-check.test.ts` checks the codes of the check of the stories; `test/unit/check-deck.test.ts` checks the severity of `layout-unknown-scheme`. They run in error in the CI.
- ESLint keeps the files of `@vignettes/storybook` that the command line imports to `@vignettes/core` and one another, in error, with a case in `test/unit/lint-boundaries.test.ts`.
- The reviewer checks by hand that a new extension declares its media, its key and its checks through `registerDeckExtension`, and the severity of each new code.
