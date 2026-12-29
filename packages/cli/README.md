# @vignettes/cli

[Vignettes](https://vignettes.io) is an open source studio where teams write slide decks in Markdown and publish them. This command line checks a deck on your computer, publishes it in a studio and reads it back.

It runs on macOS or Linux, with Node 22 or later. There is nothing to install: `npx vignettes --help` lists commands, and `npx vignettes <command> --help` lists the options of one.

## Check a deck

```bash
npx vignettes check talk.md
```

This finds mistakes, missing images and missing Storybook stories. It writes nothing.

- An error breaks a slide or loses content, and blocks publishing.
- A warning does not block publishing.

Images must be in the same folder as the deck, or below it. A local image inside an HTML comment is sent too, and is not reported if it is missing.

`check` and `push` also take the `.zip` file that a studio gives when you download a deck with images.

## Sign in

In your studio, open the page "Access tokens" and create a token with the right to publish. Then run this command with the address of your studio, and give the token when asked:

```bash
npx vignettes login --instance https://app.vignettes.io
```

The token is kept in your computer's keychain or, if there is none, in a file that only your account can read.

A studio can hold several spaces, one per team. If you belong to several, add `--space <name>` to each command. `npx vignettes whoami` lists them.

## Publish a deck

```bash
npx vignettes push talk.md
```

This sends the deck and its images, and publishes at once: people who can see the deck see the new version. To see what would happen without sending anything, add `--dry-run`.

A new deck is private and takes the name of its file. You share it in the studio. To choose its folder there, use `--folder`, or a `project:` line at the top of the file.

To read a deck back:

```bash
npx vignettes pull talk
```

This writes the published version to `talk.md`, and its images to `media/`. Add `--draft` to get the draft instead: the version being written in the studio.

## When push stops

`push` stops, without changing the deck in the studio, when your version would erase someone else's work: the deck changed there since your last `pull` or `push`, or someone has it open.

It knows this from a `.vignettes` folder next to your file. Git ignores that folder, so `push` also stops when a file comes from Git or another computer and differs from what is published.

To keep both versions, get the draft in another folder:

```bash
npx vignettes pull talk --draft --out other-folder
```

Copy your change into that file, then push it.

If someone has the deck open in the editor, wait until they leave: `--force` does not help. Otherwise, to replace their version, push with `--force`:

```bash
npx vignettes push talk.md --force
```

If this replaces a draft, the draft is first saved next to your file, as `talk.md.replaced-…`. It may be another person's work, so add `*.md.replaced-*` to `.gitignore`. Published versions stay in the studio's history.

## Move a group of decks

Versions of the same talk can form a family: they share one card in the studio's catalog and stay in one folder. To move them, take them out of the family, move them, then put them back:

```bash
npx vignettes set talk talk-en --no-family
npx vignettes set talk talk-en --folder conferences/2027
npx vignettes set talk talk-en --family "Talk"
```

## Use it in a script

A script skips `login`: set the variables `VIGNETTES_TOKEN` and `VIGNETTES_INSTANCE`. With `--json`, a command gives one JSON document and asks no question. Columns count from 0 in JSON, and from 1 on screen.

Exit codes:

- `0`: success, warnings included
- `1`: an error in a file, or the studio refused something
- `2`: the command is not written correctly, or a file, a token or a studio address is missing
- `3`: token refused
- `4`: you do not have the right
- `5`: it would replace someone else's work
- `6`: the studio cannot be reached, or got too many requests
- `70`: a bug in the command line
- `130`: stopped with Ctrl+C

Before version 1.0.0, commands and codes may change from one version to the next.
