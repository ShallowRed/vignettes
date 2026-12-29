# Access

Who opens, edits and shares a deck, and the rules that the routes of the API share. `layers/studio/shared/access/decide.ts` holds the decisions as pure functions, and `layers/studio/server/utils/access.ts` applies them to a request. The [guide for authors](https://vignettes.io/en/docs/studio/roles-and-sharing) presents these rules to the people who use the studio.

## Roles

An account is `owner`, `editor` or `viewer` in a space, and `anonymous` without a membership. The server reads the role at each request ([0016](decisions/0016-role-read-from-the-database-at-each-request.md)).

- An editor edits every deck of the space, creates decks and folders, and sets the status, the password and the folder of a deck.
- An owner also manages the members and the grants on folders, and empties the trash.
- A viewer opens the public decks and those that a grant opens.

A personal space has one owner, and its other members are viewers.

An open space keeps at least one open owner: a person who has opened the space, and whose account is neither suspended nor closed. The routes refuse the departure, the change of role or the closing of an account that would leave it without one (409). Only the suspension of an account can.

An owner invites a person by their handle. Until this person opens the space, its members see the handle alone, so that nobody learns whether the instance had the account.

## Opening a deck

- `public` opens a deck to everyone.
- `semi-private` opens it to whoever types its password.
- `private` opens it to the editors, the owners and the holders of a grant, who also open a semi-private deck without its password.

The database gives the status and the password of a deck once it is published or edited by an editor (`managed`), and its frontmatter before. The server refuses with 401 to a visitor, who can sign in, and with 404 to a signed-in account, as for a deck that does not exist. A write answers 403 to an account that may only read. On a frozen or archived deck, the text and the comments are closed to everyone, and the settings stay open.

The catalog lists every published public deck to everyone, unless it is archived ([0030](decisions/0030-every-public-deck-in-the-public-catalog.md)), and the others to those who open them without a password. An image of `/media/` opens to whoever can open a deck that cites it, or once cited it.

## Grants

A grant opens a deck to one account, as `viewer` or `editor`, with or without an expiry. A grant on a top-level folder opens every deck under it, and the stronger of the two applies.

Whoever may edit a deck shares it, by the exact handle of an account, since a list would show them logins they do not know. A person other than the owner cannot change their own grant, nor give one that outlasts it.

A viewer who holds an `editor` grant works as an editor on its decks, and creates decks in a folder granted to them. The status, the password, the folder and the trash stay with the editors and the owners. A first publication by this person therefore takes no access from the text ([0023](decisions/0023-publication-by-an-account-without-a-global-role.md)).

## A space that does not publish

The decks of a new space open to its editors, its owners and the holders of a grant, until `mise run space:publishes <name> on` ([0045](decisions/0045-a-new-space-keeps-its-decks-private.md)). A publication that asks for another status writes a private deck and answers `keptPrivate`. Turning the setting on makes every deck private and erases its password, so that no earlier choice opens a deck again.

## Suspension

`mise run space:suspension` suspends a space: its members read that it is suspended, its owners read the reason, and everyone else gets the 404 of an unknown space. `mise run account:suspension` makes an account act as a visitor in every space, and suspends its personal space. Neither deletes anything.

## Closing

An owner closes a space, and a person closes their account, from the page `/account`. An owner who has opened the space, or the person, opens it again as it was within `CLOSING_DAYS`. The first space of the instance stays open.

- A closed space gives everyone the 404 of an unknown space, except its members, who read on the studio until when it can be opened again (403, `space-closing`).
- A closed account acts as a visitor in every space, and its personal tokens answer 403. The pages of the studio, the privacy page apart, lead it to `/account`. Its personal space closes with it, and its decks stay in the spaces of its teams.
- An owner downloads the decks of a closed space, trash included.
- A suspension goes before: nobody closes, reopens or downloads a suspended space. Its end gives the whole `CLOSING_DAYS` again.

Without `NUXT_SPACE_SIGNUP`, an instance closes nothing more, and still reopens what is closed.

With `NUXT_SPACE_PURGE`, the server then erases for good what nobody opened again within `CLOSING_DAYS`:

- An erased space keeps no deck, folder, comment, member or title. Its address stays taken, and answers the 404 of an unknown space.
- An erased account takes its personal space with it. Its decks stay in the spaces of its teams, where the history and the comments show a deleted account. A later login creates a new account.
- An account waits, with its personal space, while it is suspended, while a space it owns is suspended, or while a team that it alone can open again was closed later than itself.
- A closed team waits while one of its owners is suspended and none can open it again.
- An invited person who never logged in is erased `CLOSING_DAYS` after the invitation at the earliest, once no space counts them as a member.

## Comments

The editors, the owners and the holders of a grant read and write the comments of a deck, even a public one ([0037](decisions/0037-comments-on-deck-pages.md)). A message is edited by its author, and deleted by its author or an owner.

## Editing together

The editor merges every keystroke, and the server checks the right of each person again every 30 seconds. With `?solo`, a person saves by hand, and the server refuses a save (409, `data.conflict`) over a newer draft.

Every write of a draft continues its Yjs lineage ([0008](decisions/0008-one-yjs-lineage-per-draft.md)). A tab that holds another one becomes read-only, and offers to reload or to copy its text.

## The API

The path of a file under `layers/studio/server/api/` or `layers/studio/server/routes/` is the address of its route, and the comment of its handler says what it does. Each `@throws` of this comment gives a code that a client can read in `data.reason`, or the field of `data` that holds the detail.

The comments leave out what holds for several routes:

- A refusal without a code: 400 for an invalid request, 401, 403 or 404 for want of a right, 404 for something absent, 409 for a state that forbids the change, 411 or 413 for a body without a length or too heavy, 429 for too many requests, 503 for a storage or a reading that does not answer.
- `data.requiresPassword` (401), from a semi-private deck opened without its password.
- `deck-limit` (400) and `space-full` (413), from a route that would take the space past its limit of decks or of images.

### Session

A session ends eight hours after the login, or after two hours without a request. A logout ends every session of the account.

### Personal tokens

A personal token lets the command line act as an account, with `Authorization: Bearer vgt_…`, capped at the role `editor`. The scope `read` reads the decks, the folders and the comments. The scope `write` also creates, saves, publishes, files and freezes decks, creates folders, and replies to and resolves comments. The status, the password and the sharing of a deck stay with a person in the browser ([0032](decisions/0032-a-token-files-a-deck-a-person-opens-its-access.md)). `TOKEN_ROUTES` lists the routes that accept a token, and the others answer 403.

### Content token

`NUXT_CONTENT_TOKEN` lets a script act as an editor in the first space, on the routes of `layers/studio/server/api/content/` and on those that read, save and publish a draft.

### Requests from another origin

A write answers 403 unless it comes from a page of the instance or carries a token. The server compares `Origin` with the address it builds from `Host` and `X-Forwarded-Proto`. A route of `/api` answers 415 to the body of a form, which another site could send with the cookie of a visitor.

### Headers

`layers/studio/server/utils/security-headers.ts` writes the headers and the content security policy. The browser blocks a script written in a deck. A deck embeds frames, images and media from any `https` address. To let another site frame a deck, add its origin to `frame-ancestors` in `BASE_DIRECTIVES`.
