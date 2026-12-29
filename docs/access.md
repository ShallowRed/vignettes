# Access

Who opens, edits and shares a deck, and the rules that every route of the API follows. `layers/studio/shared/access/decide.ts` holds the decisions as pure functions, and `layers/studio/server/utils/access.ts` applies them to a request. The [guide for authors](https://vignettes.io/en/docs/studio/roles-and-sharing) presents the same rules to the people who use the studio.

## Roles

An account is `owner`, `editor` or `viewer` in a space, by its membership, which the server reads at each request ([0016](decisions/0016-role-read-from-the-database-at-each-request.md)). Without a membership, it is `anonymous` there.

- An editor opens and edits every deck of the space, creates decks and folders, sets the status, the password and the folder of a deck, moves decks to the trash and restores what it holds.
- An owner also manages the members, their roles and the grants on folders, moves folders to the trash and erases what it holds.
- A viewer opens the public decks and those that a grant opens.

`NUXT_OWNER_LOGINS` and `NUXT_EDITOR_LOGINS` give a role at login, in the first space. Another account becomes a viewer, or, with `NUXT_SPACE_ADDRESSES`, joins no space until an owner invites it or a deck is shared with it. An owner can invite a GitHub or a Google handle before its first login.

## Opening a deck

The server decides in this order:

1. A deck in the trash answers 404, to a read and to a write.
2. The database gives the status and the password of a deck once it is published or edited by an editor (`managed`). Before that, its frontmatter does.
3. A space that does not publish serves each deck as private.
4. `decideAccess()` compares the status with the role and the grants of the account.

The status says who opens the deck:

- `public` opens it to everyone.
- `semi-private` opens it to whoever types its password. Without a password in the database, nobody opens it.
- `private` opens it to the editors, the owners and the holders of a grant.

Editors, owners and holders of a grant open a semi-private deck without its password.

A refused read or edit answers 401 to a visitor, who can sign in, and 404 to a signed-in account, as for a deck that does not exist. On an instance without `NUXT_SPACE_ADDRESSES`, an account without a role in the space gets 401 too. An account that reads a deck without the right to edit it gets 403 on a write.

A frozen or archived deck answers 403 to every write of its text.

### The catalog

`canList()` decides separately what the catalog lists: every public deck that is not archived, to everyone ([0030](decisions/0030-every-public-deck-in-the-public-catalog.md)), and every deck to the editors, the owners and the holders of a grant on it. A semi-private deck is reached by its link. An unpublished deck is listed to those who can edit it.

The lifecycle of a deck, `live`, `frozen` or `archived`, changes how it is served and whether it is listed, and leaves its access as it is.

### Uploaded images

An image of `/media/` opens to whoever can open one of the decks that cite it, and answers 404 to the others. A deck that once cited an image keeps opening it until the deck is erased.

### Passwords

The right password sets a cookie for 24 hours, signed with the hash of the password: changing the password ends the cookies already given. An address has 10 attempts every 5 minutes. `pnpm hash-password` writes the hash that a frontmatter takes.

## Grants

A grant opens a deck to one account, to read it (`viewer`) or to edit it (`editor`), with or without an expiry. A grant on a folder opens every deck of the folder and of its subfolders. Grants on folders are set on top-level folders ([0029](decisions/0029-subfolders-for-navigation.md)), and the stronger of the two grants applies.

Whoever may edit a deck shares it, so that a team shares its decks without going through its owner. Two rules limit a person other than the owner:

- They remove their own grant and cannot change it.
- A grant they give ends at the latest when their own access ends.

They name an account by its exact handle, since a list or a search would show them logins they do not know. A person shares 30 times every 10 minutes at most.

### A collaborator

An account without a role above `viewer` that holds an `editor` grant works as an editor on the decks of that grant: it opens the editor, joins the real-time session, uploads images, publishes and shares. With a grant on a folder, it also creates and copies decks there. A copy it makes is private. The status, the password, the folder and the trash stay with the editors and the owners.

## Publishing

A publication writes the title and the theme of the text on the deck. `publicationAccess()` decides its access ([0023](decisions/0023-publication-by-an-account-without-a-global-role.md)):

- A deck already `managed` keeps its status, its password and its folder, whatever its text says.
- A first publication by an editor, an owner or the content token takes them from the text.
- A first publication by a collaborator takes none from the text: the deck stays in its folder. It is private, or keeps the status and the password of its published text when it already has one.

## A space that does not publish

A space opens its decks by a public status or a password when it publishes ([0045](decisions/0045-a-new-space-keeps-its-decks-private.md)). A new space does not, and the first space of an instance does. `mise run space:publishes <name> on|off` changes it.

While it does not, its decks open to its owners, its editors and the holders of a grant. A publication that asks for another status writes a private deck, and its answer carries `keptPrivate`. The settings of a deck refuse another status and a password (409, `space-private`).

Turning the setting off keeps the status and the password of each deck. Turning it on makes every deck private and erases its password, so that no earlier choice opens a deck again. `servedAccess()` applies the setting wherever the server reads the access of a deck.

## Suspension

`mise run space:suspension <name> on <reason>` suspends a space. Its members read that it is suspended (403, `space-suspended`), its owners also read the reason, and everyone else gets the 404 of an unknown space. `mise run account:suspension <id> on <reason>` suspends an account, which then acts as a visitor in every space, and whose tokens answer 403. `off` ends a suspension, which deletes nothing. The first space and its owners cannot be suspended.

## Comments

Comments are open to the signed-in accounts that hold a role of editor or owner, or a grant on the deck or its folder, even on a public deck ([0037](decisions/0037-comments-on-deck-pages.md)). Whoever may edit the deck resolves a thread, and so does its author. A message is edited by its author, and deleted by its author or an owner. A frozen or archived deck shows its comments and refuses new ones.

## Editing together

The editor opens in real time: every keystroke is merged, and the server checks the right of each person again every 30 seconds. With `?solo`, a person saves by hand. A solo save names the draft it started from, and the server refuses it (409, `data.conflict`) when someone saved in the meantime or when a real-time session is open.

A draft has one Yjs lineage, which every write of the server continues ([0008](decisions/0008-one-yjs-lineage-per-draft.md)). A tab that holds another one becomes read-only, and offers to reload or to copy its text. When a script publishes a new version, a draft that held the text of the replaced version takes the new text, and a draft with other changes stays as it is.

## The API

`layers/studio/server/api/` answers under `/api`, and `layers/studio/server/routes/` under the root. The path of a file is the address of its route, and the JSDoc comment of its handler says what the route does, for whom, and what it answers. Each `@throws` of this comment gives a refusal: its status, then in backquotes its code when it has one, the value of `data.reason` or the field of `data` that holds the detail.

The rules below hold for every route, and the comments leave them out: the access to a deck, which answers 401, 403 or 404 without a code, the 429 that follows too many wrong passwords, and the refusals of this section. A 500 is a fault of the server.

### Session

A session ends eight hours after the login, or after two hours without a request. A logout ends every session of the account. A change of role ends them too on an instance without `NUXT_SPACE_ADDRESSES`.

### Personal tokens

A personal token lets the command line act as an account, with `Authorization: Bearer vgt_…`. It has the rights of its account, capped at the role `editor`, and applies a change of role or of grant at the next request.

- The scope `read` reads the decks, the folders and the comments. `write` also creates, saves and publishes a deck, replies to and resolves comments, and files, freezes and unfreezes a deck. The status, the password and the sharing of a deck stay with a person in the browser ([0032](decisions/0032-a-token-files-a-deck-a-person-opens-its-access.md)).
- `TOKEN_ROUTES` of `layers/studio/server/utils/personal-token.ts` lists the routes that accept a token, with the scope of each one. Another route answers 403.
- A token lasts 90 days by default and 365 at most. The database keeps the SHA-256 of its secret, which the studio shows once.
- The server answers 429 after 300 requests of a token in 5 minutes, and after 20 invalid tokens from one address in 10 minutes.

The log names a token by its prefix.

### Content token

`NUXT_CONTENT_TOKEN` lets a script write decks in the first space without an account. The routes of `layers/studio/server/api/content/` accept it, and so do those that read a draft, save it and publish it. It acts as an editor there, and every other route ignores it.

### Requests from another origin

A write answers 403 unless it comes from a page of the instance or carries a token. The opening of `/collab` always comes from a page of the studio, and answers 403 otherwise. The server compares `Origin` with the address of the request, which it builds from `Host` and `X-Forwarded-Proto`. A `Host` that is not a valid host answers 400.

A route of `/api` answers 415 to the body of a form, except the upload of an image: a page of the instance could send one with the cookie of its visitor.

### Size of a request

A body above 2 MB answers 413, or above 11 MB for an image. A body without `Content-Length` answers 411.

### Headers

`layers/studio/server/utils/security-headers.ts` writes the headers of every response, and `pagePolicy()` the content security policy of a page:

- The scripts are those of the build. A script written in a deck has no nonce, and the browser blocks it.
- A deck embeds frames, images and media from any `https` address, and from `localhost` for a page served on the machine of the presenter. The browser blocks another `http` address.
- The studio frames its own pages. To let another site frame a deck, add its origin to `frame-ancestors` in `BASE_DIRECTIVES`.
- Over https, `Strict-Transport-Security` covers the subdomains of the host, which must then all answer over https.
