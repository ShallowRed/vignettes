---
name: writing-decks
description: >-
  Write or edit a deck for Vignettes, the presentation engine built on Nuxt,
  MDC and reveal.js. Use when authoring a Vignettes .md deck in any project,
  writing its outline, titles and slide text for its purpose (presentation of
  finished work, proposal to approve, workshop, demo, explanation),
  choosing its frontmatter and how it splits into slides, placing annotations (`:layout`,
  `:subtitle`, `:slide-background`), using its components (`::Columns`,
  `::Notes`, `::Scheme`, `::Diagram`, `::Sequence`, `::JsonTour`, `::Chart`), embedding live Storybook
  stories (`:layout{src="story:…"}`, `::StoryFrame`, `::Screens`), checking a deck
  with the `vignettes` command line, pushing it to an instance or pulling it
  back, moving it to a folder or setting its alias or family on the instance, or
  preparing a deck to import, republish or freeze.
---

# Writing a Vignettes deck

A deck is one markdown document with YAML frontmatter, written in the dialect that `@vignettes/core` defines and `@vignettes/nuxt` renders with reveal.js. The names this dialect accepts are listed in `references/format.md`, generated from the code; the other files teach how to write each part:

- `references/format.md`: every frontmatter key, annotation, layout attribute and component, by name.
- `references/syntax.md`: frontmatter, slide boundaries, annotations and layouts.
- `references/components.md`: how to write a component, and which one to choose.
- `references/component-reference.md`: each component with an example and its attributes.
- `references/explanation-kit.md`: why an arrow, a color or a pictogram does not show, and a file commented over several slides.
- `references/charts.md`: a chart over several panels, its colors, the values its options take.
- `references/storybook-stories.md` and `references/storybook.md`: live stories, their size, and frozen decks.
- `references/cli.md`: the `vignettes` command line, which checks a deck, sends it to an instance and reads it back.

Use only the names these files list. An unknown component renders nothing, and an unknown layout falls back to the default one.

## Where a deck is written

- In the studio editor of a Vignettes instance: several people edit the same draft live, and publishing makes a version. The database of the instance holds the published version.
- In a content directory (the `presentations/` directory of an instance, or another repository): the file is an archive or a stub. `mise run content:import` imports the stubs the database does not own yet, `mise run content:republish -- <slug>` republishes a deck from its file, and `mise run content:push -- <slug>` sends a stub to a deployed instance.
- In any other project: write the file, then check it and send it to an instance with the `vignettes` command line (section « Checking and publishing the deck »). Without a personal token, import the file on the instance. The new presentation dialog of the studio takes the `.md` file and reads its title and theme from the frontmatter, which must give a `title`; it names the key of a refused value. The menu of a deck's card in the catalog downloads its published Markdown for whoever may read the deck, and its draft for whoever may edit it; the editor downloads both.

A file changed after its import changes nothing on the instance until it is pushed or republished.

## Writing the deck

Start from the frontmatter:

```yaml
---
title: One sentence that names the subject
lang: fr
theme: dsfr
---
```

By default, `---` and `----` lines cut the slides. With `split: heading` under `syntax:` in the frontmatter, the headings cut them. Pick one per deck.

With either rule, a `##` slide that holds its heading and at most one paragraph of 140 characters or fewer is a section, which the themes paint in contrast. A `##` slide with more content, a list, a component or a `:layout` takes the layout of a content slide. Write a section as its `##` heading alone, or with one short sentence under it.

One idea per slide: the heading places the slide in the deck, the body states the idea, and the subtitle adds a precision such as the state the slide describes. The detail goes to `::Notes`, which the speaker view shows, and vertical slides hold the depth a question might call for.

Before writing the slides, read `references/writing.md`: establish the need the deck answers, then follow its principles for the outline, the titles and the composition of each slide. The rules of the project and of the author of the deck take precedence over these principles.

## Live Storybook stories

Declare one Storybook root in the frontmatter (`storybook: https://…`) and name each story by its id, `<componentId>--<storyName>`, as the Storybook manager shows it after `/story/` in its address. The components build the iframe address from these two; a Storybook address pasted in a slide breaks the frozen copy of the deck.

- One story beside the text: `:layout{media="right" size="2/3" src="story:<id>"}`. The core reads the earlier `:layout{story=…}` until 2027-12-04: convert it in an existing deck.
- Several side by side: `::Screens` holding `::StoryFrame` blocks.
- A slide that shows screens, with the detail in `::Notes`: `:layout{screen}` gives the screens the height the one-line heading leaves (`heading="hidden"` gives them the whole slide). Leave `ratio` out so each screen fills its room; with a `ratio`, two screens side by side keep the height their width allows.
- A screen takes clicks once the audience clicks it, so a story with a `play` function leaves the keyboard to the deck.
- `viewport` sets the width the story renders at before it is scaled to its frame: raise it to show more of the page, lower it to zoom in. Galleries of three columns or more read better with a lower value or `ratio="portrait"`.
- `npx vignettes check` reads the `index.json` of the Storybook and warns, as `story-unknown`, on each id the index does not list as a story: fix the id before pushing.
- A local Storybook that is stopped leaves empty frames; a deployed one must allow being framed by the instance. A deck frozen with a built Storybook serves the stories from its own copy (`references/storybook.md`, section on frozen decks).

## Checking and publishing the deck

Run the command line with `npx vignettes`, or `vignettes` when it is installed; `npx vignettes <command> --help` lists the options of a command, and `references/cli.md` explains when `push` stops and what each exit code means.

1. `npx vignettes check <file> --json` reports the problems the studio editor shows, and reads the index of the Storybook a deck declares. Fix each error and each warning, then run it again until it reports no error.
2. To send the deck to an instance, the person signs in once: they run `npx vignettes login --instance <origin>` and type a personal token from the Access tokens page of the studio. `npx vignettes whoami` shows the instance and the account the command line uses, and the spaces of the account. When it lists several spaces, ask the person which one holds the deck, and give `--space <name>` to each command below.
3. `npx vignettes push <file> --dry-run --json` reads the instance and gives the action of each deck, the folder of a deck to create and the images to upload. Show this plan to the person, and run `npx vignettes push <file>` once they agree. A deck the command creates goes into the folder that `--folder` or the `project` key names, else into the default folder of the space that `npx vignettes default-folder` shows, and stays private. To put it in another folder, check with `npx vignettes folders --json` that the folder exists and that `canCreateDeck` is true, then give `--folder <path>`, `folder` or `folder/subfolder` for a subfolder. When the folder does not exist, run `npx vignettes create-folder <path>` once the person agrees, with segments in lowercase letters and dashes; after a network error, run `folders` again before creating it again. An account without a global role gets `token-forbidden` from `create-folder`: the person asks an owner for the folder.
4. To change a deck that is on an instance, find its slug with `npx vignettes list`, then start from its draft: `npx vignettes pull <slug> --draft --out <folder>`, then edit the file, check it and push it.
5. Code 5 means that someone changed or published the deck in the studio since the file was pulled, that the deck is open in the editor, or, with the action `published-ahead`, that the folder keeps no record of the version the file comes from, as for a file from git, another clone or another worktree. Tell the person what the command says. When it says that the archive comes from another space or another instance, or that the folder records the deck from there, ask the person where the deck goes before any other command. To keep both versions, pull the draft into another folder with `npx vignettes pull <slug> --draft --out <folder>`, carry the change over to that file, check it and push it. `--force` replaces the work of another person, which the history of the studio keeps: run it only when the person asks for it.
6. To move a deck that is on an instance to another folder, or to set its stable address (`/p/<alias>`), its family, its variant label or the deck that replaces it, run `npx vignettes set <slug…>` with the option of each setting to change (`--folder <path>`, `--alias <slug>` for a single deck, `--family <name>`, `--variant <label>`, `--replaced-by <slug>`, or its `--no-` form) and `--dry-run --json`, show the result to the person, then run the same command without `--dry-run`. `references/cli.md` gives the order of commands that moves a whole family to another folder. The front matter key `project` sets the folder of a deck only when `push` creates it.

Then open the deck in the studio editor or on `/slides/<slug>` of the instance, and read each slide at presentation size. The editor preview follows the cursor, so the slide under edit is the one on screen.
