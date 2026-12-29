# @vignettes/cli

The command line of Vignettes. `vignettes check` reads deck files and reports the problems the studio reports in its editor, without writing a file. `vignettes login`, `whoami` and `logout` sign in to an instance with a personal token, show the account of the token and revoke it. `vignettes list` lists the decks the account of the token sees on an instance, `vignettes folders`, `create-folder` and `default-folder` list and create its folders and set the folder of the decks `push` creates, `vignettes push` sends decks with their local images to an instance and publishes them, `vignettes pull` writes the text of decks and their images from an instance, `vignettes set` files decks in a folder and a family, `vignettes freeze` and `unfreeze` freeze a deck on its published bundle and make it editable again, and `vignettes comments` reads, replies to and resolves comments on a published deck.

```bash
npm install --global @vignettes/cli
vignettes check talk.md
```

`npx @vignettes/cli check talk.md` runs it without an installation. The package runs on macOS and Linux, with Node 22 or later. Its version is 0.x: under [Semantic Versioning](https://semver.org/#spec-item-4), the commands, the options, the JSON document and the codes may change at any release before 1.0.0.

## Checking a deck

```bash
vignettes check talk.md appendix.md
```

The command reads every file first, with the local images it cites, then checks each one with `checkDeck` of `@vignettes/core`, which knows the components built into the command line, those of `@vignettes/schemas`, `@vignettes/storybook` and `@vignettes/charts` included. It also checks each image a deck cites by a path relative to its file, the `src` of an HTML `<img>` element included: the image is read from the folder of the deck or one of its subfolders, symbolic links resolved, and an instance accepts its format and its weight. A file is read as UTF-8. It writes a line per problem, then a count:

```
talk.md:7:3  error  frontmatter  Value refused: this key takes a number, such as 1280.
talk.md:31:1  warning  unknown-component  Unknown component “Callout”: the studio shows its content without formatting.
1 file checked: 1 error, 1 warning, 0 info.
```

Each line gives the file, the line and the column from 1, the severity, the code of the problem and its message. An error breaks or drops content, a warning changes what the author probably meant, an info asks for a cleanup without effect on the slide.

A check that an extension adds may read addresses that a deck names, such as the address of an index file. `check` and `push` read them after the files and, for `push`, before the first request to the instance: each address once per command, four at a time, with a `GET` without a token or a cookie, over `https:`, or over `http:` to `localhost` and `127.0.0.1`. They follow no redirection, stop after 10 seconds and read at most 5 MB of JSON. `check` and `push` read the index of the Storybook a deck declares under its `storybook` key, at `<storybook>/index.json`, to find the stories the deck cites. Version 0.2.0 reads a story written `src="story:<id>"` on `:layout`; version 0.1.0 refuses it. Version 0.3.0 reads the `Chart` component of `@vignettes/charts` and the attributes written in the YAML head of a block; version 0.2.0 reports `Chart` as an unknown component. Version 0.5.0 reports as errors a `::Chart` that cannot be drawn and an alias in a YAML head or in the frontmatter; version 0.4.0 accepts them. Version 0.6.0 reports as an error, `too-many-brackets`, the lines that hold more than 2,000 closing brackets between two empty lines; version 0.5.0 accepts them. Version 0.7.0 reports as errors a deck whose tables hold more than 1,000 cells, `too-many-table-cells`, and a deck of more than 100,000 characters, `deck-too-long`; version 0.6.0 accepts such tables and decks up to 1,000,000 characters. Version 0.7.0 reports `deck-body-too-large` only when the instance refuses the request; version 0.6.0 reports it from `check` too. Version 0.11.0 reports `block-in-item`; version 0.10.0 accepts the block without a warning. Version 0.11.0 reads the `href` of a `::StoryFrame`; version 0.10.0 reports it as an unknown attribute, and refuses `href="story:<id>"`.

With `--json`, the standard output holds one JSON document, and the columns count from 0:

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

`ok` is true when no file has an error. A command that stops writes `{ "ok": false, "cli", "command", "instance", "space", "error": { "code", "message" } }` instead, for example with the code `missing-file` for a file that does not exist. `--help` and `--version` write their text whatever the options.

## Codes of the problems

An HTML comment that starts its line, or that opens and closes on one line, gives no problem, an image whose file is absent included; `too-many-brackets` and `too-many-table-cells` count its text all the same. A comment of several lines that is indented, under a list item for instance, is read as text. A local image in a comment is sent like the others when its file can be read, so that its path is right once the comment is removed.

- `frontmatter`, error: the front matter has no closing line, its YAML cannot be read, it gives no title, or one of its values is refused.
- `malformed`, error: the attributes of a component cannot be read, for a missing brace, quote or space, for a value that holds its own quote or for typographic quotes, or its YAML head cannot be read, for a YAML error, a key written twice or a YAML alias (`*name`), or for a missing closing `---` line.
- `component-attribute`, warning: an attribute the component does not know, a value it reads otherwise than written, an address whose scheme no extension built into the command line declares, or an attribute it requires.
- `unclosed`, error: a component block open to the end of the text.
- `block-in-item`, warning: a component block opened right under a list item or a quote, which goes into that item.
- `too-many-brackets`, error: lines that hold, between two empty lines, more than 2,000 closing brackets `]`, which the preview and the published deck cannot read; the problem is placed on the first of these lines.
- `too-many-table-cells`, error: tables that hold together more than 1,000 cells in a deck, headers included, which the server takes more than half a second to display on a small machine while the other readers wait; the problem is placed on the header of the table at which the count passes the limit.
- `refused`, error: an address or an attribute binding the deck refuses, or an `http://` address the browser blocks in the studio.
- `layout-unknown-attribute` and `layout-invalid-value`, warnings: an attribute of `:layout` that it does not know, or a value outside its set.
- `layout-missing-source` and `layout-behind-needs-image`, errors: a media without an address, or a media behind the text that is not an image.
- `layout-unused`, info: an attribute of `:layout` without effect with this placement of the media.
- `layout-unknown-scheme`, warning: a `src` of `:layout` written `scheme:id` whose scheme no extension built into the command line declares; the slide shows no media.
- `legacy`, info: a form of an earlier version of the format, which the studio converts.
- `story-unknown`, warning: a story the deck cites, `src="story:<id>"` or the `story` of `::StoryFrame`, that the index of its Storybook does not list as a story.
- `story-storybook-missing`, warning: the deck cites a story and has no `storybook` key, so the slide shows no story.
- `story-unchecked`, info: the command line could not read the index of the Storybook, and gives the reason: an address that is not a full `https:` address, an `http:` address of another host than `localhost` and `127.0.0.1`, the network, an error or a redirection, an answer that is not JSON or is over 5 MB, an index without `entries`.
- `chart-description`, error: a `::Chart` whose description cannot be drawn: an unknown mark, key or value, or a field that its data lacks.
- `chart-data`, error: a `::Chart` whose CSV is absent or cannot be read: an empty or repeated column name, a row with more or fewer cells than the header, or a column with two decimal marks.
- `unknown-component`, warning: a component absent from the components built into the command line; the studio shows its content without formatting.
- `icon-outside-theme`, warning: an icon whose collection the theme of the deck does not name, or whose name has no collection prefix, which the slide does not show; a deck without a theme is checked with `minimal`, the default theme of the command line, and an instance may have another default theme. A deck whose theme the command line does not know gets no such warning.
- `unknown-theme`, info: a theme absent from the themes built into the command line, which an instance may publish.
- `image-missing`, error: no file at the path of a local image, read from the folder of the deck.
- `image-outside-deck`, error: a local image whose path leads out of the folder of the deck and of its subfolders, symbolic links included; the command line reads none of its bytes.
- `image-unreadable`, error: a local image that the command line cannot read: a folder or another entry that is not a file, a file you have no right to read, or a path the system refuses.
- `image-type`, error: a local image whose bytes show none of the formats an instance accepts: PNG, JPG, WEBP, GIF, SVG or AVIF.
- `image-too-large`, error: a local image of more than 10 MB.
- `image-unplaced`, error: the path of a local image that the command line cannot replace: in the front matter, a path written otherwise than in block style on the line of its key; in an HTML `<img>` or a reference definition, a path that holds a character reference such as `&amp;`.
- `image-source-other`, warning: an image address that is neither a path relative to the deck, nor a path of the site, nor an `http://`, `https://` or `data:image` address.
- `image-unread`, warning: a relative path of an image written in the `src` of an HTML element other than `<img>` or in an attribute such as `data-src`, in a markdown reference definition that no image uses, or as the address of a page, which the command line leaves as written. In a deck split at separators, the command line reads a definition written in the slide of its image, after a blank line, a heading or another definition, and outside a component.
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

An instance is a Vignettes studio, named by its origin. `login` asks for a personal token without showing what you type; the studio creates the token on its Access tokens page. `--token-stdin` reads the token from the standard input, as in `vignettes login --instance https://app.vignettes.io --token-stdin < token.txt`. The command checks the token with the instance, then shows the account, its role, or its spaces with its role in each ([The spaces of an instance](#the-spaces-of-an-instance)), the scope of the token and its expiry. It keeps the token in the keyring of the system, the macOS Keychain or the Secret Service of Linux. When the keyring cannot keep it, the token goes into `credentials.json`, which your account alone can read, and the command says so on the standard error. It registers the instance in `config.json` under its host, or under the name `--name` gives, with the place of its token, the keyring or the file; the first instance registered is the default one. Both files are in `$XDG_CONFIG_HOME/vignettes`, `~/.config/vignettes` by default, and `config.json` holds no token. `login` stops on a registered instance: run `logout` first.

Each command reads the instance from `--instance`, an origin or the name of a registered instance, then from `VIGNETTES_INSTANCE`, then takes the default instance. It sends `VIGNETTES_TOKEN` when the variable is set, and otherwise the token kept for the instance, read at the place its registration names. When that place is the keyring and the keyring cannot be read, locked for example, `whoami` and `logout` stop and ask you to unlock it, without contacting the instance. If the keyring stays unreadable, revoke the token on the Access tokens page of the studio, then run `vignettes logout --local`. An origin starts with `https://`, or with `http://` for `localhost`, `127.0.0.1` and `[::1]`. The command line sends the token to this origin only: an instance that answers with a redirection stops the command, and the message names the address it redirects to.

`whoami` shows the instance, the account, its role or its spaces, and the scope, the prefix and the expiry of the token. `logout` revokes the kept token on the instance, then erases it from the machine and removes the registered instance. When the instance refuses the token, revoked or expired already, `logout` erases it all the same. When the instance cannot be reached or answers with an error, or when the keyring cannot erase the token, the token and the registered instance stay on the machine, so that `logout` can run again. On a registered instance whose token is missing from its place, `whoami` stops and names `logout`, which removes the instance and exits with 0. `logout` stops while `VIGNETTES_TOKEN` is set, since it revokes the token kept on this machine.

`logout --local` removes the instance and its token from the machine without reading the token and without contacting the instance, for a keyring that stays unreadable or an instance that was shut down. The token stays valid on the instance until you revoke it on the Access tokens page of the studio; the command names it by its prefix on the standard error, and says so when the keyring cannot erase it.

With `--json`, with the `CI` variable set or without a terminal on the standard input, the commands ask no question: `login` then reads the token with `--token-stdin` only. The `instance` of the JSON document gives the origin of the instance.

### The spaces of an instance

```bash
vignettes list --space atelier
vignettes push talk.md --space atelier
```

An instance can serve several spaces, each with its members, its folders and its decks. The name of a space is the first part of its addresses in the studio: `atelier` in `https://app.vignettes.io/atelier/edit/talk`. A token opens every space of its account, with the role of the account in each. `whoami` writes a line per space, with its name, its title and that role; with `--json`, `spaces` gives `name`, `title` and `role` for each space. A space you are invited to is listed once you have opened it in the studio; `--space` names it before that. On an instance whose addresses name no space, the result gives `role`, the role of the account, and no `spaces`.

Each command that reads or writes decks, comments or folders works in one space. `--space` names it, by its current name or an earlier one. Without `--space`, the command takes the space of an account that has a single one, and stops an account of several spaces with `missing-space`, code 2, and the names of these spaces. An account without a space stops with `no-space`, code 4, and a space that does not exist, or where the account has no role, with `unknown-space`, code 4. The command reads the token to find the space, and sends no other request before it knows it. The `space` of the JSON document gives the current name of the space, or null when the command stopped before finding it and on an instance whose addresses name no space. There, a command takes no `--space`, and stops with `unknown-space` when it gets one.

Most commands that a message names leave out `--instance` and `--space`: give them again when you ran the first command with them.

Version 0.11.0 adds `--space` and the `space` of the JSON document; version 0.10.0 refuses the option, and works in the first space of an instance that serves several. Version 0.11.0 reads the token for `default-folder` alone and for `default-folder --clear`; version 0.10.0 sends no request for them.

## Listing the decks of an instance

```bash
vignettes list
vignettes list --json
```

`list` writes a line per deck the account of the token sees in the catalog of the space, in its order: the slug, the status, the folder or `-`, the date of the last change as `YYYY-MM-DD` or `-`, and the title. With `--json`, each result gives `slug`, `title`, `folder`, `alias`, `status`, `lifecycle`, `published`, `editable`, whether the account may edit the deck, `unpublishedChanges`, whether its draft differs from its published version, for a deck the account may edit and null for another. It also gives `theme`, `family`, `variant`, the label of the deck among the variants of its family, `replacedBy`, the slug of the deck that replaces it, and `updatedAt`, the date of the last change as an ISO string. For a published deck, the date is its last publication or the last change of its settings, or the save of its draft when the account may edit the deck and the draft differs from the published version; a deck never published dates from its draft. Each of these six fields (`alias`, `theme`, `family`, `variant`, `replacedBy`, `updatedAt`) is null when the deck has none, and on an instance of an earlier version of Vignettes, which does not give them to a token. An instance that does not open its catalog to a token, one of an earlier version of Vignettes, stops the command with `route-refused`, code 4.

## Folders

```bash
vignettes folders
vignettes create-folder vrac --title "Vrac"
vignettes create-folder vrac/drafts --title "Drafts"
vignettes default-folder vrac/drafts
```

A folder holds decks and subfolders, and a command names a subfolder by its path, `folder/subfolder`. Version 0.8.0 creates a subfolder with `create-folder folder/subfolder` and gives the `parent` of a subfolder in `folders --json`; version 0.7.0 refuses the path with `invalid-folder-slug` and gives no `parent`.

`folders` writes a line per folder the account of the token sees in the space, in its order: the path, `create` when the account may create a deck in it, `read` when it may not, `-` on an instance of an earlier version that does not say, the title, and `(default)` for the default folder of the space on this machine. With `--json`, each result gives `slug`, the path, `parent`, the top-level folder of a subfolder or null, `title`, the title or else the last segment of the path, `grant`, the grant of the account on the folder (`editor`, `viewer`, or null when the account holds no grant on the folder, as an account of a global role), `canCreateDeck`, true, false or null, and `default`. An account of a global role sees every folder; another account sees the folders where it has a grant or a deck it lists.

`create-folder <path>` creates a folder in the space, or a subfolder of an existing folder for a path `folder/subfolder`, with the title `--title` gives, or the last segment of the path. Each segment holds letters, digits, dashes and underscores, and starts with a letter or a digit; another path stops the command with `invalid-folder-slug`, code 2, before any request. The instance sets how deep a folder may go. The command reads the token first: a token of the scope read stops it with `folder-read-scope`, code 4. An account without a global role cannot create a folder, and the instance refuses it with `token-forbidden`, code 4: ask an owner for the folder. A path that a folder holds, one in the trash included, or that the instance reserves, gives `folder-taken`, code 5. When the parent of a subfolder is not a top-level folder of the space outside the trash, the instance refuses the subfolder with `folder-parent-refused`, code 4; an instance of an earlier version, without subfolders, refuses every subfolder with the same code: update the instance. After a network error, run `folders` before creating the folder again. With `--json`, the result gives `slug` and `title`.

`default-folder <path>` sets the default folder of the space on this machine: the folder of a deck `push` creates when neither `--folder` nor the `project` key names one. The command checks the form of the path as `create-folder` does, then that the instance lists the folder and that the account may create a deck in it, and stops with `folder-refused`, code 4, otherwise. `default-folder` alone shows the default folder, and `default-folder --clear` removes it; both read the token to find the space, and send no other request. With `--json`, the result gives `folder`, the default folder after the command, or null. The default folders are in `folders.json`, beside `config.json`, one per space, under the key that [the state file](#the-state-file) uses: `login` and `logout` leave them, and a token of `VIGNETTES_TOKEN` takes the default folder of its space on the origin of `VIGNETTES_INSTANCE`. An account of a global role that wants a deck without a folder removes the default folder first, with `default-folder --clear`.

## Filing decks

```bash
vignettes set talk talk-en --folder conferences/2026 --family "Talk" --dry-run
vignettes set talk --alias talk
vignettes set talk-en --variant EN --replaced-by talk-2027
vignettes set talk --no-family --no-alias
```

`set` changes settings of decks that exist on the instance, without their text or its versions: `--folder` moves them to a folder or a subfolder by its path, `--alias` sets the stable address (`/p/<alias>`) of a single deck, `--family` puts them in a family, whose decks share a card in their folder, `--variant` gives their label among the variants of the family, and `--replaced-by` names the deck that replaces them. `--no-folder`, `--no-alias`, `--no-family`, `--no-variant` and `--no-replaced-by` clear the setting, and a setting the command does not name keeps its value. The status, the password and the sharing of a deck stay in the studio. `push` reads the front matter key `project` only when it creates a deck: `set --folder` moves a deck that exists.

The command needs a token of the scope write of an account of the owner or editor role, as the settings panel of the studio. A slug, an `--alias` or a `--replaced-by` that is not a slug, `--alias` with more than one deck, a `--folder` that is not a path `folder` or `folder/subfolder`, no setting, a setting given with its `--no-` form, or more than 299 slugs, which would take the command over the 300 requests of a token an instance accepts in 5 minutes, stops the command with code 2 before any request (`invalid-deck-name`, `alias-with-decks`, `invalid-folder-slug`, `nothing-to-set`, `conflicting-options`, `too-many-requests-planned`). The command then reads the token: a token of the scope read stops it with `set-read-scope`, code 4, and an account without a global role with `token-forbidden`, code 4. It then sends one request per deck, in the order of the slugs. The instance checks each deck as the settings panel does: a folder that does not exist, a family filed in another folder, a replacement that is not a deck or would loop, an alias already held by another deck, or an alias change on a frozen or archived deck refuses the deck with `refused`, code 1, and the message of the instance. A deck that does not exist, is in the trash or is not in the catalog of the studio gives `forbidden`, code 4. After these two refusals, the command sends the next decks; a refusal of the token or a failure of the instance stops the command, as for `push`, and the next decks are `skipped`. An instance of an earlier version of Vignettes stops the command with `route-refused` or `setting-refused`, code 4.

`--dry-run` sends the same requests, which the instance checks without writing, each deck against the settings the decks have now. A new family takes the folder of its first deck, so `--family` refuses the next decks of another folder, under `--dry-run` too. When `--folder` or `--no-folder` also moves a deck the family already has, `--dry-run` may refuse a deck that the command accepts. Each result of the JSON document gives `slug`, `action`, `message` and, for `set` and for `would-set` under `--dry-run`, the settings of the deck after the command: `folder`, `alias`, `family`, `variant` and `replacedBy`, null when the deck has none; `alias` is null too on an instance of an earlier version of Vignettes, which does not give it to a token. The message names the settings the deck has and the ones the command cleared. The actions are `set`, `would-set`, `refused`, `forbidden`, `stopped` and `skipped`. Version 0.10.0 adds `set`; version 0.9.0 reports it as an unknown command. Version 0.11.0 adds `--alias` and `--no-alias`, and the `alias` of the results of `set` and `list`; version 0.10.0 refuses both options.

A family stays inside one folder, so a command that moves every deck of a family to another folder refuses each of them. Take them out of the family, move them, then put them back in it:

```bash
vignettes set talk talk-en --no-family
vignettes set talk talk-en --folder conferences/2027
vignettes set talk talk-en --family "Talk"
```

## Publishing a deck

```bash
vignettes push talk.md --dry-run
vignettes push talk.md
```

`push` reads every file with its local images and checks them as `check` does. When a file has an error, it sends nothing and exits with 1. It then checks the token with the instance, reads the deck on the instance, and creates it when it does not exist, uploads each local image, saves the text as the draft and publishes it. The slug of a deck is the name of its file without `.md`, or `--slug` for a single file. A deck that the command creates goes into the folder that `--folder` names, else the `project` key of the front matter, else the default folder of the space ([Folders](#folders)), a subfolder by its path `folder/subfolder`, and stays private: you set its access in the studio. A `--folder` that is not a path of this form stops the command with `invalid-folder-slug`, code 2, before any request. An account without a global role creates a deck in a folder where it has the editor grant. The text sent is the file where each local image is replaced by the address the instance gives it, `/media/<name>`; the file keeps its paths. `push` uploads each local image at each run, and an instance stores an image once under its name.

### The archive of a deck

`check` and `push` read the archive of a deck, a `.zip` file that the studio downloads for a deck with images and that holds `<slug>.md`, `vignettes.json` and the images of `media/`. They read it as they read the folder it unzips to: the text cites each image by `media/<name>`, and a local path of the text without an entry in the archive is `image-missing`. The slug of the deck is the name of its `.md` file, or `--slug`. An archive that holds more than 100 MB, more than 300 images, an image over 10 MB, a file other than these, or an image whose bytes do not give its name stops the command with the code 2 and its reason; an archive compressed again by hand, with one root folder, `__MACOSX/` and `.DS_Store` files, reads as the one the studio wrote. Version 0.9.0 reads an archive; version 0.8.1 stops `check` and `push --slug` with `not-utf8`, and `push` without `--slug` with `invalid-slug`. Version 0.11.0 reads the archive of a deck of another space than the first; version 0.10.0 stops on it with `archive-refused`.

`push` of an archive reads and writes no state file. Its base is the version that `vignettes.json` names, when it names the instance, the space and the slug that `push` targets; an archive that names no space comes from the first space of its instance: an archive downloaded from the studio, edited, then pushed to the same deck goes while nobody has published since, and stops with `published-ahead` otherwise ([The state file](#the-state-file)). An archive without that version, or that names another space, stops on a published deck as a file without a record, and `push --force` replaces the published version. The copy of a draft that `--force` replaces goes beside the archive.

The command publishes a deck whose draft on the instance is its text, the draft of its creation, the published version, or the draft the file was pulled from. It stops on a draft that holds changes someone made in the studio, with the code 5: open the deck in the studio, or run the command again with `--force`, which first writes the replaced draft beside the file, as `<slug>.md.replaced-<stamp>`. That copy holds the draft of another person: do not commit it, and add the line `*.md.replaced-*` to the `.gitignore` of the repository of the decks. A deck open in the editor of the studio, or a draft saved by someone else between the read and the save, stops the deck with the code 5, and the command can run again. Each save and each publication carries the digest of the text it read or sends, and the instance refuses it when the draft holds another text. An instance that does not repeat that digest runs a version without the check: the command stops with the code 6, and the message names `vignettes pull` to read what the instance holds. Update the instance before pushing.

The decks go one after the other. A refusal of a deck, codes 1, 4 and 5, lets the next decks go; a refusal of the token or a failure of the instance, codes 3 and 6, stops the command, and the next decks are `skipped`. The command counts the requests it may send before the first one and stops above 300, the requests of a token an instance accepts in 5 minutes. It retries nothing: after a stop, run the same command again, and it resumes where it stopped.

`--dry-run` sends the reads alone. Each result of the JSON document gives `file`, `slug`, `action`, `url`, the address of the deck in the studio, `message`, `problems` and `warnings`, and `files`, the local images the command sent with the name the instance gives them, a line each in the text output. For `create` and `created`, `folder` gives the folder of the deck, or null for a deck without a folder, and the message names it. With `--dry-run`, `files` names the images the command would upload, and `writes` the writes it would send. The actions are `created`, `published`, `identical`, `unpublished-draft`, `creation-unfinished`, `published-ahead`, `live-session`, `conflict`, `exists`, `digest-unchecked`, `forbidden`, `refused`, `stopped` and `skipped`, and `create` and `publish` under `--dry-run`.

A rule of the command line can refuse a deck that a newer version accepts: update the command line before you report a refusal in an issue of https://github.com/ShallowRed/vignettes/issues. During a deployment that runs two containers, the instance sees the editor sessions of one container: a deck open in the editor on the other one is published with the text sent, and the session then saves its own text as the draft.

## The state file

`pull` and `push` record, for each deck file, the version of the instance it comes from: the digest of the published version, and of the draft after `pull --draft` and after `push`. They write it in `.vignettes/state.json`, in the folder of the file, under the key of the space and the slug of the deck, and they write `.vignettes/.gitignore` so that git leaves the folder out. The key of a space is the origin of the instance for its first space and for an instance whose addresses name no space, and the origin followed by `#` and the number of the space for another one: a space that changes its name keeps its records, and two decks of the same slug in two spaces have one record each. `push` writes it after `created`, `published` and `identical`, and `pull` after `written` and `identical`. `pull` first removes the records of this slug in the other spaces and instances that name another text than the one it writes: the next `push` there stops.

`push` stops with the code 5 (`published-ahead`) and writes nothing when the published version of the instance differs from the text sent and is not the one the file was pulled or pushed from: someone published or unpublished the deck in the studio, or the folder holds no record of the deck, as after a fresh clone, in another worktree or on another machine. When an archive comes from another space or another instance, or when the folder records this slug from there, the message says so: check with it that the command names the space you want. A deck that does not exist on the instance goes, and so does a deck without a published version whose record names none, or that has no record. Two ways out:

- `vignettes pull <slug> --draft --force --out <folder of the file>` copies the file beside itself, writes the draft of the instance and records it; make your change again in the file, then push it;
- `vignettes push <file> --force` replaces the published version, which the history of the studio keeps.

A deck pushed with `--slug` takes the same `--slug` on `push --force`, and `pull` writes the draft to `<slug>.md`.

The state file keeps one record per folder and slug: `push other.md --slug talk` in the folder where `talk.md` was pulled reads the record of `talk`. A deck file that comes from git (`git pull`, another branch) has no record of the version it holds, and stops the same way. A state file that cannot be read stops `pull` and `push` before any request, with the code 2: remove it.

## Reading a deck from an instance

```bash
vignettes pull talk
vignettes pull talk --draft --out decks
```

`pull` writes the published version of each deck to `<slug>.md`, in the folder `--out` names or in the current one; `--draft` reads the draft, the text of an editor session open in the studio included, else the published version. The file holds the text the instance sends, where each downloaded image is cited as `media/<name>`. The command writes through a temporary file, `.<slug>.md.<random>.tmp`, then a rename, and writes each image the same way, through `media/.<name>.<random>.tmp`: a command stopped before the rename leaves the temporary file, which the next command ignores and which you can remove. It stops on a symbolic link at `<slug>.md`. A local file that holds the same text stays as it is (`identical`); a local file with another text stays too, with the code 5 (`local-differs`), unless `--force`, which first copies it to `<slug>.md.replaced-local-<time>`.

The command downloads each image uploaded to the instance that the text cites by `/media/<name>` to `media/<name>`, in the folder of the file, and the file cites it as `media/<name>`; `push` uploads it again under the same name, so a pulled file pushed unchanged to the same instance gives `identical`, and pushed to another instance carries its images. The name of an image is the digest of its bytes: an image already in `media/` with the bytes of its name needs no request, and an image whose bytes do not give its name is not written. An image the instance refuses, cannot find or will not serve keeps its address, with the warning `image-unpulled`; an address with a query or a fragment, or written in another form of the front matter, stays as written. A local image of `media/` with other bytes stops the deck with the code 5, as a local file does, unless `--force`, which first copies it beside itself (`replacedImages`). A file of an earlier `pull`, which cites `/media/<name>`, is written again with the local paths, without `--force`. The command counts its requests before the images of each deck, one per image to download, and stops above 300, the requests of a token an instance accepts in 5 minutes.

## Freezing a deck

```bash
vignettes freeze talk --bundle talk
vignettes freeze talk --archive
vignettes unfreeze talk
```

A frozen deck is served by its alias, `/p/<alias>`, from a bundle that `mise run freeze` built from its published version and published, and its editors cannot edit it. `freeze <slug>` freezes the deck on the bundle `--bundle` names, or else on the first of the bundle of the deck, its alias and its slug whose bundle holds the page of the deck. `--archive` archives it: an archived deck is frozen and leaves the public catalog. `freeze` moves a frozen deck to archived with `--archive`, and an archived deck to frozen without it. `unfreeze <slug>` makes a frozen or archived deck live and editable again; the deck keeps the name of its bundle for the next freeze. Both commands take an account of a global role, owner or editor, and a token of the scope write. The bundles belong to the first space of an instance: in another space, the instance refuses `freeze` with `instance-error`, code 6, and the message gives its reason. Version 0.4.0 adds `freeze` and `unfreeze`; version 0.3.0 reports both as unknown commands.

A slug or a bundle name that is not a slug stops the command with `invalid-deck-name`, code 2, before any request. An instance that refuses the change answers with one of these codes, which the text output writes before its sentence and the JSON result gives in `reason`, with the code 5:

- `no-alias`: the deck has no alias, so `/p/` cannot lead to its bundle;
- `no-bundle`: no bundle holds the page of the deck; ask the people who run the instance to build and publish it with `mise run freeze -- --pull <slug>`;
- `unpublished`: the instance has a static bucket, and the bundle is not published in it; ask the people who run the instance to publish it with `mise run freeze -- --pull <slug>`;
- `stale`: the text of the bundle differs from the published version of the deck, or the deck has no published version; ask the people who run the instance to build and publish the bundle again with `mise run freeze -- --pull <slug>`;
- `name-taken`: another deck answers to the name of the bundle, by its bundle, its slug or its alias, a deck in the trash included;
- `already`: the deck is in the state `freeze` asks for already;
- `not-frozen`: `unfreeze` of a live deck;
- `changed`: someone published the deck or changed its state while the instance read it.

A deck that does not exist or is in the trash, an account without a global role and a token of the scope read give `lifecycle-forbidden`, code 4. With `--json`, the result of an accepted change gives `slug`, `lifecycle` (`frozen`, `archived` or `live`), `frozenBundle` and `message`; a refusal gives `slug`, `reason` and `message`.

## Reading and resolving comments

```bash
vignettes comments talk
vignettes comments talk --status all --json
vignettes comments reply talk 42 "Adjusted the spacing on the header."
vignettes comments resolve talk 42 --reply "Fixed in the new version."
vignettes comments resolve talk 42 --reopen
```

`comments <slug>` lists the comments of a published deck the account of the token may read, grouped by slide and by `StoryFrame`, with each thread's id, status, version (`vN`, and the current version when they differ), coordinates when pinned, and messages. A slide keeps one heading when a publication moves it: its last known position, and `Slide 3 in v1` names the version of that position when no listed comment of the slide is on the version online. `Frame 2` gives the place of a frame on its slide when listed comments are on several frames of the same source. `--status` filters threads by `open` (the default), `resolved` or `all`. With `--json`, the result gives `slug`, `currentVersionId`, `currentVersionNumber` and `threads`. A token of the scope read suffices to list comments.

`comments reply <slug> <id> <message>` appends a reply to thread `<id>` on `<slug>`, with a token of the scope write. Write `--` before a message that starts with a dash, after the options: `vignettes comments reply talk 42 -- "- Header fixed"`. With `--json`, the result gives `slug`, `threadId` and `message`. When the instance does not confirm the reply, the command stops with `comment-reply-unconfirmed`, code 6: the thread may hold the reply, which `comments <slug>` shows.

`comments resolve <slug> <id>` resolves thread `<id>`, or reopens a resolved thread with `--reopen`, with a token of the scope write. With `--json`, the result gives `slug`, `threadId`, `status`, `thread`, and `reply` when `--reply` is passed. With `--reply <message>`, or `--reply=<message>` for a message that starts with a dash, the command posts the reply first, then updates the thread status; if the reply succeeds and the status change fails, the command reports both the saved reply id and the status error, and its JSON result holds `reply`, `statusChanged` and `error`. `statusChanged` is `false` when the instance refuses the change, and `null` when it does not confirm it. When the message asks to run the command again, leave out `--reply`, which would post the reply a second time. A single operand after `comments` is read as `<slug>`, even when it is `reply` or `resolve`; passing a subcommand argument, `--help`, `--reply` or `--reopen` selects `comments reply` or `comments resolve`.

A message holds 4,000 characters at most: a longer one stops `reply` and `resolve --reply` with `comment-too-long`, code 2, before any request. An instance accepts 60 comment actions of an account in 10 minutes, and `resolve --reply` counts for two: past them, both commands stop with `too-many-comment-writes`, code 6.

An unpublished deck, a deck in the trash or a deck outside the account's circle stops the command with `deck-not-found`, code 4; an unknown thread id stops with `comment-not-found`, code 2; a token of the scope read on `reply` or `resolve` stops with `comment-read-scope`, code 4; a frozen or archived deck or an insufficient permission stops with `comment-forbidden`, code 4; reaching the reply limit stops with `comment-limit-reached`, code 5; an instance of an earlier version of Vignettes stops with `route-refused` (code 4) or `route-unknown` (code 6). Version 0.11.0 adds the three commands; version 0.10.0 reports `comments` as an unknown command. Version 0.11.2 adds `comment-reply-unconfirmed` and the `null` of `statusChanged`.

## Exit codes

- 0: success; for `check`, no file has an error.
- 1: a file has an error; for `push`, the instance also refused a deck or an image; for `set`, the instance refused the settings of a deck.
- 2: a usage error, such as an unknown option or command, an extra argument, a missing file, a file that cannot be read or is not UTF-8, an archive that `check` or `push` refuses, a slug that `push`, `pull`, `freeze`, `unfreeze`, `set` or `comments` refuses, a `set` without a setting or with a setting and its `--no-` form, a folder path that `push`, `create-folder`, `default-folder` or `set` refuses, an invalid `--status`, thread id, empty message or message too long (`comment-too-long`) on `comments`, an unknown thread id (`comment-not-found`), a symbolic link where `pull` writes, a folder that differs from the front matter, a deck to create without a folder for an account without a global role, a copy of a replaced draft that holds other bytes, more than 300 requests, a missing instance or token, an account of several spaces without `--space` (`missing-space`), a registered instance at `login`, a registered instance whose token is missing, a registration that another command dropped during `login`, a keyring that cannot be read or cannot erase the token, or a state file `.vignettes/state.json` that cannot be read.
- 3: the instance refuses the token, which is unknown, revoked or expired, or refuses every token of this address for 10 minutes after 20 refused ones.
- 4: the instance refuses the request: the account or the scope of the token lacks the right, the deck is in the trash, or it asks for its password; the account has no space, or no role in the space that `--space` names (`no-space`, `unknown-space`); for `push`, `create-folder`, `set` and `comments reply`/`resolve`, a token of the scope read; for `create-folder`, a subfolder whose parent the instance refuses; for `push` and `default-folder`, a folder where the account may not create a deck; for `freeze`, `unfreeze`, `set` and `comments`, a deck that does not exist, is unpublished, is in the trash or is outside the account's circle, or an account lacking the right (`comment-forbidden`); for `set`, a setting the instance refuses to a token, on an instance of an earlier version (`setting-refused`); for any command, a route the instance does not open to a token, on an instance of an earlier version (`route-refused`).
- 5: for `pull`, a local file that holds another text; for `push`, a published version the file was not pulled or pushed from, a draft on the instance that the command did not send, a deck open in the editor, a draft changed since the command read it or since it created the deck, a slug taken on the instance, or a creation that stopped before its access was set; for `create-folder`, a path that a folder holds or that the instance reserves; for `freeze` and `unfreeze`, a refusal of the instance, whose code the result gives; for `comments`, a thread at its reply limit (`comment-limit-reached`).
- 6: the instance cannot be reached, redirects, does not know the route, answers with an error, gives an answer the command line does not read, refuses a token over 300 requests in 5 minutes or an account over 60 comment actions in 10 minutes (`too-many-comment-writes`), or does not repeat the digest of the text `push` sent.
- 70: an internal error of the command line.
- 130: stopped by Ctrl+C.

## Trying it from the repository

```bash
pnpm --filter @vignettes/cli build
node packages/cli/dist/cli.mjs check examples/controle-du-theme.md
```

The build writes one file, `dist/cli.mjs`, that holds the code of `@vignettes/core`, `@vignettes/schemas`, `@vignettes/storybook` and `@vignettes/charts`. `node packages/cli/src/cli.ts` runs the sources without a build.

`mise run dev` serves the studio of the repository over https through portless, at `https://vignettes-studio.localhost`, or `https://<branch>.vignettes-studio.localhost` in a worktree. Node trusts the certificate of portless when `NODE_EXTRA_CA_CERTS` names its authority, as the [portless README](https://github.com/vercel-labs/portless#readme) says:

```bash
NODE_EXTRA_CA_CERTS=~/.portless/ca.pem node packages/cli/dist/cli.mjs login --instance https://vignettes-studio.localhost
```
