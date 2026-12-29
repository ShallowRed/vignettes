# @vignettes/cli

The command line of Vignettes checks slide decks, publishes them on a studio with their images, and reads them back.

```bash
npx @vignettes/cli check talk.md
```

`npm install --global @vignettes/cli` installs it as `vignettes`. It runs on macOS and Linux, with Node 22 or later. Before version 1.0.0, a release may change its commands, its options, its JSON document and its codes. `vignettes --help` lists the commands, `vignettes <command> --help` the options of one, and `vignettes --version` gives the version to quote in an issue.

## Checking a deck

```bash
vignettes check talk.md appendix.md
```

`vignettes check` reports the problems that the studio shows in its editor, then the images and the stories that a deck cites and that are missing. It writes no file:

```
talk.md:7:3  error  frontmatter  Value refused: this key takes a number, such as 1280.
talk.md:31:1  warning  unknown-component  Unknown component “Callout”: the studio shows its content without formatting.
1 file checked: 1 error, 1 warning, 0 info.
```

An error breaks or drops content. A warning changes what the author probably meant. An info asks for a cleanup without effect on the slide. Each line gives the file, the line and the column from 1, the severity, the code and the message.

A local image is read from the folder of the deck or one of its subfolders. For a deck that cites stories, `check` and `push` read `<storybook>/index.json`, over `https:`, or `http:` for a local address, without a token or a cookie.

A rule of the command line can refuse a deck that a newer version accepts: update it before you report a refusal in an [issue](https://github.com/ShallowRed/vignettes/issues).

### JSON output

With `--json`, a command writes one JSON document on the standard output, in which the columns count from 0:

```json
{
  "ok": false,
  "cli": "0.11.2",
  "command": "check",
  "instance": null,
  "space": null,
  "results": [
    {
      "file": "talk.md",
      "problems": [
        { "line": 7, "column": 2, "severity": "error", "code": "frontmatter", "message": "Value refused: this key takes a number, such as 1280." }
      ]
    }
  ]
}
```

A command that stops writes `error`, with a `code` and a `message`, in place of `results`. With `--json`, with the variable `CI` or without a terminal, a command asks no question.

## Codes of the problems

An HTML comment that starts its line, or that opens and closes on one line, gives no problem, except that its text counts for `too-many-brackets` and `too-many-table-cells`. A local image in a comment is sent with the others.

- `frontmatter`, error: the front matter has no closing line, its YAML cannot be read, it gives no title, or one of its values is refused.
- `malformed`, error: the attributes of a component cannot be read (a missing brace, quote or space, a value that holds its own quote, typographic quotes), or its YAML head cannot be read (a YAML error, a key written twice, a YAML alias `*name`, a missing closing `---`).
- `component-attribute`, warning: an attribute the component does not know, a value it reads otherwise than written, an address whose scheme no extension built into the command line declares, or an attribute it requires.
- `unclosed`, error: a component block open to the end of the text.
- `block-in-item`, warning: a component block opened right under a list item or a quote, which goes into that item.
- `too-many-brackets`, error: more than 2,000 closing brackets `]` between two empty lines, which the preview and the published deck cannot read.
- `too-many-table-cells`, error: more than 1,000 table cells in a deck, headers included. The problem is on the table that passes the limit.
- `refused`, error: an address or an attribute binding the deck refuses, or an `http://` address the browser blocks in the studio.
- `layout-unknown-attribute` and `layout-invalid-value`, warnings: an attribute of `:layout` that it does not know, or a value outside its set.
- `layout-missing-source` and `layout-behind-needs-image`, errors: a media without an address, or a media behind the text that is not an image.
- `layout-unused`, info: an attribute of `:layout` without effect with this placement of the media.
- `layout-unknown-scheme`, warning: a `src` of `:layout` written `scheme:id` whose scheme no extension built into the command line declares; the slide shows no media.
- `legacy`, info: a form of an earlier version of the format, which the studio converts.
- `story-unknown`, warning: a story the deck cites, `src="story:<id>"` or the `story` of `::StoryFrame`, that the index of its Storybook does not list as a story.
- `story-storybook-missing`, warning: the deck cites a story and has no `storybook` key, so the slide shows no story.
- `story-unchecked`, info: the command line could not read the index of the Storybook, and gives the reason.
- `chart-description`, error: a `::Chart` whose description cannot be drawn: an unknown mark, key or value, or a field that its data lacks.
- `chart-data`, error: a `::Chart` whose CSV is absent or cannot be read: an empty or repeated column name, a row with more or fewer cells than the header, or a column with two decimal marks.
- `unknown-component`, warning: a component absent from the components built into the command line; the studio shows its content without formatting.
- `icon-outside-theme`, warning: an icon whose collection the theme of the deck does not name, or whose name has no collection prefix, which the slide does not show; a deck without a theme is checked with `minimal`, and a deck whose theme the command line does not know gets no such warning.
- `unknown-theme`, info: a theme absent from the themes built into the command line, which an instance may publish.
- `image-missing`, error: no file at the path of a local image, read from the folder of the deck.
- `image-outside-deck`, error: a local image whose path leads out of the folder of the deck and of its subfolders, symbolic links included; the command line reads none of its bytes.
- `image-unreadable`, error: a local image that the command line cannot read: a folder or another entry that is not a file, a file you have no right to read, or a path the system refuses.
- `image-type`, error: a local image whose bytes show none of the formats an instance accepts: PNG, JPG, WEBP, GIF, SVG or AVIF.
- `image-too-large`, error: a local image of more than 10 MB.
- `image-unplaced`, error: the path of a local image that the command line cannot replace: in the front matter, a path written otherwise than in block style on the line of its key; in an HTML `<img>` or a reference definition, a path that holds a character reference such as `&amp;`.
- `image-source-other`, warning: an image address that is neither a path relative to the deck, nor a path of the site, nor an `http://`, `https://` or `data:image` address.
- `image-unread`, warning: a relative path that the command line leaves as written: in an HTML element other than `<img>`, in an attribute such as `data-src`, in a reference definition that no image of its slide uses, or as the address of a page.
- `image-not-replaced`, warning: a relative path of an image that stays in the text sent to an instance, in a form the command line does not read.
- `deck-empty` and `deck-too-long`, errors: an empty deck, or a deck of more than 100,000 characters, which an instance refuses.

`push` gives these codes too, which come from the instance or from its options:

- `image-refused`, error: the instance refused a local image, with its message and its reason.
- `instance-refused`, error: the instance refused the request of a deck, with its message and the version of the command line.
- `deck-limit`, error: the space holds as many decks as it may, trash included, and takes no new one; the decks that exist still go.
- `deck-body-too-large`, error: the instance refused the request of a deck as too large (413), with its message.
- `uploaded-image-unknown`, warning: the file cites an image uploaded to an instance, `/media/<name>`, that no text of the deck on this instance cites: the image may come from another instance.
- `folder-ignored`, warning: `--folder` on a deck that exists, whose folder the command leaves as it is.
- `draft-online`, warning: the published version is the text sent, and the draft on the instance differs from it.
- `published-replaced`, warning: the publication replaces a published version that held another text, which the history of the studio keeps.
- `kept-private`, warning: the text asks for the status `public` or `semi-private`, and the space keeps every deck private: the deck is published for the people it is shared with.
- `image-unpulled`, warning: `pull` did not download an image uploaded to the instance, which the file keeps citing by `/media/<name>`.
- `state-unwritten`, warning: the command line could not write `.vignettes/state.json`, so the next `push` of the file stops on its published version until a `pull` or a `push` records it.

## Signing in to an instance

```bash
vignettes login --instance https://app.vignettes.io
vignettes whoami
vignettes logout
```

An instance is a studio, named by its origin. `vignettes login` asks for a personal token, which you create on the Access tokens page of the studio, checks it, and shows the account, its rights and the expiry. A script gives the token on the standard input, with `--token-stdin`.

A token has the scope `read` or `write`. `push`, `create-folder`, `set`, `freeze`, `unfreeze`, `comments reply` and `comments resolve` need `write`.

The token goes to the keyring of the system, or to `credentials.json`, readable by your account alone, when the keyring cannot keep it. `config.json` holds the registered instances, each under its host or the name that `--name` gives. Both files are in `~/.config/vignettes`, or `$XDG_CONFIG_HOME/vignettes`.

A command takes its instance from `--instance`, an origin or a registered name, then from `VIGNETTES_INSTANCE`, then takes the first one registered. It sends `VIGNETTES_TOKEN` when that variable is set, else the token kept for the instance, and to this origin only: a redirection stops the command.

`vignettes whoami` shows the account of the token. `vignettes logout` revokes the token on the instance, then erases it from the machine. When the instance cannot be reached or the keyring stays locked, `vignettes logout --local` erases it from the machine alone; revoke it on the Access tokens page of the studio.

### The spaces of an instance

An instance can serve several spaces, each with its members, its folders and its decks. The name of a space is the first part of its addresses: `atelier` in `https://app.vignettes.io/atelier/edit/talk`. `whoami` lists the spaces of the account, with its role in each. A space you are invited to is listed once you have opened it in the studio; `--space` names it before that.

```bash
vignettes push talk.md --space atelier
```

`--space` names the space in which a command works. An account of a single space can leave it out, and an account of several gets `missing-space` with their names. On an instance whose addresses name no space, a command takes no `--space`. A command that a message suggests leaves out `--instance` and `--space`: give them again.

## Listing the decks of an instance

`vignettes list` writes a line per deck that the account sees: the slug, the status, the folder, the date of the last change and the title. With `--json`, each result also gives `alias`, `lifecycle`, `published`, `editable`, `unpublishedChanges`, `theme`, `family`, `variant`, `replacedBy` and `updatedAt`, null when the deck has none.

## Folders

```bash
vignettes folders
vignettes create-folder talks/2027 --title "Talks of 2027"
vignettes default-folder talks/2027
```

A folder holds decks and subfolders, on two levels, and a command names a subfolder by its path, `folder/subfolder`.

- `vignettes folders` lists the folders that the account sees, with `create` when it may create a deck there, `read` otherwise, and `(default)` for the default folder. With `--json`, each result gives `slug`, `parent`, `title`, `grant`, `canCreateDeck` and `default`.
- `vignettes create-folder <path>` creates a folder, or a subfolder of an existing one. It needs the role of editor or owner.
- `vignettes default-folder <path>` sets the folder of the decks that `push` creates in this space, on this machine. Without a path, it shows the folder, and `--clear` removes it.

A segment of a path holds letters, digits, dashes and underscores, and starts with a letter or a digit.

## Filing decks

```bash
vignettes set talk talk-en --folder conferences/2027 --family "Talk" --dry-run
vignettes set talk --alias talk
vignettes set talk-en --variant EN --replaced-by talk-2027
```

`vignettes set` changes the settings of decks that exist, and leaves their text. It needs the role of editor or owner. A setting that the command does not name keeps its value.

- `--folder` moves the decks to a folder, and `--no-folder` out of any folder.
- `--alias` gives one deck its stable address, `/p/<alias>`, and `--no-alias` removes it.
- `--family` puts the decks in a family, which shares one card in its folder, and `--no-family` takes them out.
- `--variant` gives the label of a deck among the variants of its family, and `--no-variant` removes it.
- `--replaced-by` names the deck that replaces them, and `--no-replaced-by` removes the link.

The status, the password and the sharing of a deck stay in the studio. `--dry-run` asks the instance to check each change without writing it.

A family stays inside one folder. To move it, take its decks out, move them, then put them back:

```bash
vignettes set talk talk-en --no-family
vignettes set talk talk-en --folder conferences/2027
vignettes set talk talk-en --family "Talk"
```

Each JSON result gives `slug`, `action`, `message` and the settings after the command: `folder`, `alias`, `family`, `variant` and `replacedBy`. The actions are `set`, `would-set`, `refused`, `forbidden`, `stopped` and `skipped`.

## Publishing a deck

```bash
vignettes push talk.md --dry-run
vignettes push talk.md
```

`vignettes push` checks every file first, and sends nothing when one has an error. For each deck, it then uploads the local images, saves the text as the draft and publishes it. The file keeps its local paths, and the text sent cites the address that the instance gives each image.

The slug of a deck is the name of its file, or `--slug` for a single file. A deck that does not exist yet is created, private, in the folder of `--folder`, else of the `project` key of its front matter, else in the default folder. You open its access in the studio.

`push` protects the work of others. It stops with the code 5:

- on a draft that holds changes made in the studio. `--force` replaces it, and first copies it beside the file as `<slug>.md.replaced-<stamp>`. That copy may hold the work of another person: add `*.md.replaced-*` to the `.gitignore` of your decks;
- on a deck open in the editor of the studio, or saved by someone during the command. Run the command again;
- on a published version that your file does not come from ([The state file](#the-state-file)).

The decks go one after the other. A refused deck lets the next ones go; a refused token or a failure of the instance stops the command. After a stop, run the same command: it resumes where it stopped. A command that needs more than 300 requests, the limit of an instance for 5 minutes, stops before the first one.

`--dry-run` reads the instance and writes nothing. Each JSON result gives `file`, `slug`, `action`, `url`, `message`, `problems`, `warnings` and `files`, the images sent, and `folder` for a deck it creates. The actions are `created`, `published`, `identical`, `unpublished-draft`, `creation-unfinished`, `published-ahead`, `live-session`, `conflict`, `exists`, `digest-unchecked`, `forbidden`, `refused`, `stopped` and `skipped`, and `create` and `publish` under `--dry-run`, with `writes`, the writes it would send.

### The archive of a deck

`check` and `push` also read the `.zip` archive that the studio downloads for a deck with images: `<slug>.md`, `vignettes.json` and the images of `media/`. An archive over 100 MB or 300 images, or that holds another file, is refused. `push` compares the published version with the one the archive was downloaded from, and keeps no record of an archive.

## The state file

`pull` and `push` record in `.vignettes/state.json`, beside the deck, the version of the instance that a file comes from. Git leaves that folder out.

`push` stops with `published-ahead` when the published version is neither the text sent nor the version recorded: someone published in the studio, or the folder has no record, as after a fresh clone or a `git pull`. Two ways out:

- `vignettes pull <slug> --draft --force --out <folder of the file>` copies your file beside itself and writes the draft of the instance. Make your change again, then push;
- `vignettes push <file> --force` replaces the published version, which the history of the studio keeps. For a deck pushed with `--slug`, give it again.

A command that cannot read the state file stops before any request: remove the file.

## Reading a deck from an instance

```bash
vignettes pull talk
vignettes pull talk --draft --out decks
```

`vignettes pull` writes the published version of a deck to `<slug>.md`, in the current folder or the one `--out` names. `--draft` reads the draft, with the text of an open editor, else the published version. The images go to `media/`, and the file cites them there, so that it can be pushed to the same instance or to another one.

A local file that holds another text stays as it is, with the code 5 (`local-differs`). `--force` replaces it, after a copy to `<slug>.md.replaced-local-<time>`. An image follows the same rule. An image that the instance refuses keeps its address, with the warning `image-unpulled`.

## Freezing a deck

```bash
vignettes freeze talk --bundle talk
vignettes freeze talk --archive
vignettes unfreeze talk
```

A frozen deck is served at `/p/<alias>` from a static bundle, and cannot be edited. The person who runs the instance first builds and publishes the bundle, with `mise run freeze -- --pull <slug>`. `vignettes freeze` then freezes the deck on the bundle that `--bundle` names, or on the one built for this deck. `--archive` also takes it out of the public catalog. `vignettes unfreeze` makes the deck live again. Both need the role of editor or owner, and work in the first space of an instance.

A refusal gives one of these codes, with the code 5:

- `no-alias`: the deck has no alias.
- `no-bundle`, `unpublished` and `stale`: the bundle does not exist, is not published, or holds another text than the published version. Ask the person who runs the instance to build and publish it again.
- `name-taken`: another deck answers to the name of the bundle.
- `already`: the deck is in this state.
- `not-frozen`: `unfreeze` of a live deck.
- `changed`: someone published the deck or changed its state during the command.

With `--json`, the result gives `slug`, `lifecycle` (`frozen`, `archived` or `live`), `frozenBundle` and `message`, and a refusal `slug`, `reason` and `message`.

## Reading and resolving comments

```bash
vignettes comments talk --status all
vignettes comments reply talk 42 "Adjusted the spacing on the header."
vignettes comments resolve talk 42 --reply "Fixed in the new version."
vignettes comments resolve talk 42 --reopen
```

`vignettes comments <slug>` lists the comments of a published deck, by slide and by story frame, with the id of each thread. `--status` takes `open`, the default, `resolved` or `all`. With `--json`, the result gives `slug`, `currentVersionId`, `currentVersionNumber` and `threads`.

`vignettes comments reply` answers a thread, and `vignettes comments resolve` closes it, or opens it again with `--reopen`. `--reply` posts a message first: when the change of status then fails, run the command again without `--reply`. A message holds 4,000 characters at most. Write `--` before one that starts with a dash, or `--reply=<message>`.

With `--json`, `reply` gives `slug`, `threadId` and `message`, and `resolve` `slug`, `threadId`, `status`, `thread` and `reply`. When the status did not change, `resolve` gives `reply`, `statusChanged`, false for a refusal and null without a confirmation, and `error`.

## Exit codes

- 0: success. For `check`, no file has an error.
- 1: a file has an error, or the instance refused a deck, an image or a setting.
- 2: the command cannot run as written: an unknown option, a missing or unreadable file, an invalid name or path, a missing instance or token, `missing-space`, a keyring or a state file that cannot be read, more than 300 requests, an unknown comment thread.
- 3: the instance refuses the token: unknown, revoked, expired, or after 20 refused tokens from this address in 10 minutes.
- 4: the account or the scope of the token lacks the right, or the deck, the folder or the space is out of its reach. An instance of an earlier version that lacks the route gives `route-refused`.
- 5: the command would replace the work of someone else, or the state of the deck refuses it: `published-ahead`, `conflict`, `live-session`, `local-differs`, a path or a slug taken, a refused freeze, a thread at its limit.
- 6: the instance cannot be reached, redirects, fails, or limits the requests: 300 for a token in 5 minutes, 60 comment actions for an account in 10 minutes.
- 70: an internal error of the command line.
- 130: stopped by Ctrl+C.

## Trying it from the repository

`node packages/cli/src/cli.ts` runs the sources, and `pnpm --filter @vignettes/cli build` writes the published file, `dist/cli.mjs`. To sign in to the studio of `mise run dev`, give Node the authority of [portless](https://github.com/vercel-labs/portless#readme):

```bash
NODE_EXTRA_CA_CERTS=~/.portless/ca.pem node packages/cli/src/cli.ts login --instance https://vignettes-studio.localhost
```
