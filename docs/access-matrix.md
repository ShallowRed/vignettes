# Access and visibility matrix

Who can open what, and who sees what in the catalog. The pure decision lives in `layers/studio/shared/access/decide.ts` (`decideAccess` for opening, `canList` for discoverability); the HTTP adapter in `layers/studio/server/utils/access.ts`.

The global role of an account, `owner`, `editor` or `viewer`, is the role of its membership in the space (`space_members`), which `server/utils/actor.ts` reads at every request. An account without a membership in the space has the role `anonymous` there: the matrix treats it as an anonymous visitor, except that with `NUXT_SPACE_ADDRESSES` a refusal answers it 404 where a visitor reads 401, and the account keeps its session, its personal tokens and its logout ([0041](decisions/0041-an-account-belongs-to-the-instance-and-joins-spaces.md)).

## Decision tree (one request on a deck)

1. **Deck in the trash?** (`decks.deleted_at`): 404 everywhere, read and write alike (`isTrashed` in the edit guards and the collab upgrade).
2. **`managed` row?** The database is the truth for the access axes. Otherwise (a deck never published nor edited by an admin), the frontmatter decides. A publication makes the row managed, with the axes of [Publishing a deck](#publishing-a-deck).
3. **Does the space publish?** (`spaces.publishes`): otherwise each deck is served as `private`, without a password, whatever its row or its text holds ([A space that does not publish](#a-space-that-does-not-publish)).
4. **`decideAccess(status, role, grant, hasPassword, passwordGranted, asksToSignIn)`**: allow / deny / needs-password (401 + `data.requiresPassword`). On a read, a refusal answers 401 to an anonymous visitor and 404 to a signed-in account, the answer of a slug that does not exist. On an edit, it answers 403 to whoever can read the deck and 404 otherwise.
5. **`canList(status, lifecycle, role, grant)`**: presence in the catalog. Listing and opening are two distinct axes.

## The four axes

| Axis | Values | Decides | Does NOT decide |
|---|---|---|---|
| `status` | `public` / `semi-private` / `private` | who can **open** | nothing else |
| `lifecycle` | `live` / `frozen` / `archived` | presence in the catalog + serving mode (static bundle) | opening (an archived private deck stays private) |
| `published` | derived (`published_version_id`) | whether servable content exists; an unpublished deck is listed to editors only | nothing else |
| `managed` | bool | which source is the truth for the metadata (database vs frontmatter) | access itself |

## Status semantics

- `public` opens to everyone, listed to everyone except when archived. To keep a deck out of the public catalog, make it private or give it a password ([0030](decisions/0030-every-public-deck-in-the-public-catalog.md)).
- `semi-private` ("Mot de passe") opens with the deck's password. The cookie lasts 24 h and carries an HMAC signature of the space, the slug, the expiry and the password hash: changing the password invalidates the cookies already issued. Attempts are limited to 10 per 5 min per IP. The hash is scrypt with N=2^14, r=8, p=5, a set of the OWASP Password Storage cheat sheet, and a hash of the former parameters is replaced at the next right password. That replacement ends the `access_<space>_<slug>` cookies already issued for the deck, and their holders type the password once more. A hash written in the frontmatter of an unmanaged deck stays until its author replaces it with `pnpm hash-password`. It fails closed: with no hash defined, nobody opens it; the UI blocks saving this state without a password. Never listed to the public (reached by link).
- `private` opens to the privileged roles (global Editor/Owner) and the grant holders. Never listed to the public.

### A space that does not publish

A space opens its decks by a public status or a password when its `publishes` setting is on ([0045](decisions/0045-a-new-space-keeps-its-decks-private.md)), which the operator of the instance changes with `mise run space:publishes <name> on|off`. A space that `space:create` adds starts with the setting off, and the first space of an instance with it on. With the setting off, the owner, the editors and the grant holders open the decks of the space. The server reads the setting once per request (`spacePublishes` of `server/utils/space.ts`), and `servedAccess` of `shared/access/served.ts` applies it where the server reads a row, in `useDeckMeta()`, and where it reads the access of a published text, in `gateOptionsOf`. The lint refuses `deckMeta` of the stores in any other module of the server. The archive of the content scripts (`useContentArchive`) holds the rows as they are; `GET /api/content/decks`, which reads it for the owners, the editors and the content token, applies `servedAccess` too.

A publication and `content:push` write a private deck there, and their answer carries `keptPrivate` when the text asks for another status. `PATCH /api/admin/decks/:slug` refuses another status and a password (`409`, `space-private` in `data.reason`), and the settings of a deck offer neither, from `publishes` of the session. Turning the setting off keeps the status and the password of the rows, which a version of the server without this setting serves as they are. Turning it on makes each deck of the space private and erases its password, trash included: an access written before opens nothing until an owner or an editor chooses it, so turning the setting off and on again loses the public statuses and the passwords of the space. The named grants stay.

### The kind of a space

`spaces.kind` is `team`, or `personal` for the space an account creates for itself. A personal space has one owner, the account that created it, and gives every other member the role `viewer`: `PATCH /api/admin/users/:id` refuses `owner` and `editor` there (`400`, `role-not-in-personal-space` in `data.reason`, from `memberRolesOf` of `shared/spaces/index.ts`). A grant still lets a viewer edit a deck or a folder.

An open space keeps at least one open owner: a person who has opened the space, and whose account logged in and is neither suspended nor closed. Only the suspension of an account by the operator can leave a space without one. `MemberStore.setRole` and `leave` read the other owners under the lock of the row of the space, so that two changes at the same time leave one, and throw `LastOwnerError`, which a route answers with a `409` (`last-owner` in `data.reason`).

In a space that does not publish, the session gives a person who is not a member the name of the address in place of the title, and no kind.

### Suspension

The operator of the instance suspends a space with `mise run space:suspension <name> on <reason>` and opens it again with `off`. `server/utils/space-state.ts` refuses every request of a suspended space before the other middlewares:

- a person who is not a member, and any request to the deck origin, get the 404 of a name that no space has had;
- a member gets a 403 with `space-suspended` in `data.reason`, and an owner the reason of the operator in `data.explanation`; the routes of the instance, the error page and the session answer them, so that they reach another space.

`mise run account:suspension <id> on <reason>` suspends an account. The account then acts as a visitor in every space, the login page gives it the reason, and its personal tokens answer 403. Its personal space closes with it, for the reason of the account (`Space.suspension`), and its team spaces stay open to their other members. The first space of the instance and its owners cannot be suspended.

An open editor reads the state of the space and the right of the account every 30 seconds, and its tab keeps the text once the server closes the connection. A suspension deletes nothing. A version of the server that predates it serves the suspended spaces and accounts as open ones.

### Closing

An owner closes a space, and a person closes their account, for `CLOSING_DAYS` of `shared/spaces/index.ts`: until the date of `closingEnd`, an owner opens the space again, and the person the account, as they were. The first space of the instance stays open.

- A closed space answers as a suspended one: the 404 of a free name to a person who is not a member and to the deck origin, a 403 to a member, with `space-closing` in `data.reason`, the date in `data.until` and `data.owner` for an owner who has opened the space.
- A closed account acts as a visitor in every space, and its personal tokens answer 403. Each page of the studio, the privacy page apart, leads it to `/account`, which reopens it (`00.space.ts`); the decks open for it as for a visitor. Its personal space closes with it (`Space.closing`); its team spaces stay open to their other members, so the account of the only open owner of a team stays open unless the team is closed (`409`, `sole-owner`).
- A suspension goes before: nobody closes, reopens or downloads a suspended space, and an account whose personal space is suspended stays open. The end of a suspension gives the whole `CLOSING_DAYS` again to the closed space, or to the closed account and the closed spaces it owns (`renewClosing`).

An instance that stops creating spaces (`NUXT_SPACE_SIGNUP`) closes no more of them, and still reopens the closed ones.

### Uploaded images

An image of `/media/<hash>.<ext>` is served with the visibility of the decks that reference it: the `deck_media` table ties each image to the decks whose text cites it, and the route serves the file as soon as one of those decks is open to the visitor. A refusal answers 404, like an image no live deck references. The associations are written at upload and at every write of a deck's text, and deleted when the deck is purged: a deck that once cited an image keeps opening it after removing it from its text.

## Grants (targeted escalation)

- A per-deck grant (`deck_permissions`) opens reading with `viewer` and editing with `editor`, on THAT deck. A grant also makes the deck appear in the holder's catalog, whatever its status.
- A folder grant (`project_permissions`, the "master key") does the same on EVERY deck of the project. The fold takes the stronger of the two (`strongerGrant`).
- A folder grant is set on a top-level folder and opens the decks of its live subfolders too: `folderGrantScope` in `server/utils/sources.ts` reads the grants of a deck of `a/b` on `a` while `a/b` is a live folder. A deck whose folder path names a trashed or unknown subfolder takes no folder grant, only its own; a deck of a top-level folder takes the grants of that folder, in the trash or not. The catalog lists `a` to whoever lists a deck of `a` or of a live subfolder of `a`, or holds a grant on `a`, and `a/b` to whoever lists a deck of `a/b` or holds a grant on `a`.
- A grant never gives `admin`: the global roles, the folder grants and the accounts belong to the global owner role.
- `canShare(role, grant)` in `decide.ts` decides who shares a deck: whoever may edit the deck (global owner or editor, `editor` grant on the deck or its folder). They list, add, change and remove the per-deck grants, up to `editor`, with an expiry or none. The routes check it through `assertCanShareDeck`, which also answers 404 for a slug with no deck. Two rules bound a sharer other than the owner. `mayWriteGrantOf`: they do not write their own grant; removing it stays open to everyone. `sharingLimit` and `mayGrantUntil`: when their own editor grants expire, the latest of them is their limit, and a grant they give or change ends by that limit, or, without raising its role, no later than it already did; a permanent editor grant or a global role sets no limit. Every sharer, the owner included, makes 30 shares and invitations at most every 10 minutes, since each one may create an account (`limitInvitations` of `server/utils/users.ts`).
- The password and the grants are **orthogonal**: the password covers sharing without an account (client demo), the grant covers identified collaboration. A grant holder skips the password.

## Publishing a deck

A publication writes the title and the theme of its frontmatter on the deck row, then makes the row `managed`. `publicationAccess` in `shared/presentations/publication-access.ts` gives the access axes (`status`, password hash, `project`), and [0023](decisions/0023-publication-by-an-account-without-a-global-role.md) records the rule:

- A `managed` row keeps its axes, so that the status an editor set and a move of its folder hold against the keys of the text.
- A row that is not `managed`, published by a global editor or owner or by the content token, takes the axes of the text.
- A row that is not `managed`, published by an account without a global role, takes none from the text. Without a published version, the deck turns private in the folder of its row. With one, it keeps the status and the password of its published text, those visitors already got, and the folder of its row; the catalog then lists it by `canList`.
- In a space that does not publish, the deck is private in every case.

## Decision: the editors of a deck share it

A team works on its own instance with one owner, and sharing a deck must not go through that owner. Whoever may edit a deck therefore manages its per-deck grants. The owner keeps the global roles, the folder grants, the members page and the trash. The status and the password stay with the global editor and owner roles (`PATCH /api/admin/decks/:slug`).

A sharer other than the owner names an account by its provider handle: they type the GitHub username or the Google address, and `POST /api/admin/decks/:slug/permissions` finds that exact account or invites it, then grants it. The list of accounts (`GET /api/admin/users`) stays with the owner: a search by prefix, or the accounts of the folder, would show logins the sharer does not already know. For the same reason, `PUT .../permissions/:userId` from a sharer other than the owner changes a grant the deck already lists: accepting any id would let them read every login through the grant list. The deck's panel reads the grants of the folder whose grants open the deck, the top-level folder of a subfolder, through the deck (`GET /api/admin/projects/:slug/permissions?deck=<slug>`), since they open the deck too.

## Invitations to a space

With `NUXT_SPACE_ADDRESSES`, a space must not learn from an invitation whether the instance already had the account. `space_members.invited_as` keeps the handle that the invitation or the share named, and every list of the space shows that handle alone, as a pending invitation, until the person opens a page of the space (`shownMember` of `server/db/identities.ts`, `visit` of `MemberStore`). An invitation opens no space by itself: after a login, a person without another space reads their invitations on the home page of the studio, and the name and the photo of the account appear to the members once it has opened the space. PostgreSQL draws the id of a new account at random for the same reason.

## Collaborators (global `viewer` role + `editor` grant)

An invited account holding only an `editor` grant (deck or folder) must be able to work as an editor on that scope. What the server accepts from them, and what the UI shows them:

| Action | Collaborator (`editor` grant) | Where |
|---|---|---|
| Open the editor, save, publish | yes, on the deck of the grant | `assertCanEditDeck` |
| Join the real-time session | yes, on the deck of the grant | `canActorEditDeck` (upgrade) |
| Upload an image | yes, through `?deck=<slug>` checked against the grant | `api/media.post.ts` |
| Download the Markdown | the published version as for reading, the draft on the deck of the grant | `gateDeckAccess`, `assertCanEditDeck` (`[slug]/markdown.get.ts`) |
| Create a presentation | yes, in a folder where they hold an `editor` grant, and in its live subfolders | `assertCanCreateInProject` |
| Copy a presentation (variant, edition) | yes, with an `editor` grant on the folder of the source; the copy is private, without the password of the source | `copyAccess`, `[slug]/duplicate.post.ts` |
| See the pencil in the catalog | yes (`canEdit` per deck, `myGrant` per folder) | `mayEdit` in `utils/catalog.ts` |
| Change the access metadata (status, password, folder) | no: global editor/owner role | `PATCH /:slug` |
| Share the deck: list, add by handle, change, remove its grants | yes, on the deck of the grant; they remove their own grant and do not change it; a grant they give ends by the end of their own access | `assertCanShareDeck`, `mayWriteGrantOf`, `mayGrantUntil` |
| Read the folder grants in the deck's panel | yes, through a deck of the grant | `GET /api/admin/projects/:slug/permissions?deck=` |
| Folder grants, global roles, trash, accounts | no: owner | `assertOwner` |

## Personal tokens

A personal token acts as its account. `getActor` reads the role of its membership at every request, and the guards read the account's grants, so a lowered role or a removed grant applies to the token from the next request. The rules are in `shared/access/tokens.ts`.

- The role of a token is the role of its account, capped at `editor` (`tokenRole`): a token of the owner acts as a global editor, and the accounts, the folder grants and the trash stay with an owner's session. On an instance that opens the acceptance kit, the token of an owner opens through `POST /auth/recette` the session of a persona whose role is below the owner.
- The scope `read` reads the decks, the folders and the comments of a deck; `write` also creates, saves and publishes a deck, uploads its images, replies to and resolves comments, and, for an account of the owner or editor role, creates a folder and files a deck: its folder, its alias, its family, its variant label and its replacement (`scopeAllows`, [0032](decisions/0032-a-token-files-a-deck-a-person-opens-its-access.md)).
- A token reaches the routes listed in `TOKEN_ROUTES` (`server/utils/personal-token.ts`), and [api-routes.md](api-routes.md#personal-tokens) lists them. Sharing a deck, creating, editing or deleting comments, and changing a deck's status or its password stay with a person in the browser. The real-time session reads the session cookie.
- Any signed-in account creates its own tokens, an invited collaborator included. A token lasts 90 days by default and 365 days at most. The database keeps the SHA-256 of the secret. The holder revokes a token in the studio, and so does an owner on an instance without `NUXT_SPACE_ADDRESSES` ([0041](decisions/0041-an-account-belongs-to-the-instance-and-joins-spaces.md)).

## Comments

Comments follow [0037](decisions/0037-comments-on-deck-pages.md), with pure rules in `layers/studio/shared/access/decide.ts` (`canReadComments`, `canComment`, `canResolveComment`, `canEditCommentMessage`, `canDeleteCommentMessage`).

- Every comment action stays inside the explicit circle of a deck: signed-in accounts with a global `owner` or `editor` role, or a live `viewer` or `editor` grant on the deck or its top-level folder. Anonymous visitors receive 401 and signed-in accounts outside that circle receive 404, even on a `public` or `semi-private` deck.
- Resolving or reopening a thread is open to anyone who may edit the deck (`mayEdit`) and to the author of the thread. Editing or deleting a message is open to its author, and a global `owner` may delete any message.
- Frozen, archived, trashed and unpublished decks refuse every comment write (403 on frozen or archived, 404 on trashed or unpublished). Trashed and unpublished decks answer 404 to comment reads as well.

## Concurrent editing

- The editor opens **in real time by default** (Yjs through Hocuspocus in Nitro): every keystroke is merged, the presence shows the peers' names. `?solo` turns the session off for a given deck (manual save; the link is offered when the connection to the real-time session is lost).
- A solo save carries the `stamp` of the loaded draft; if someone saved in the meantime, the server refuses (`409`, `data.conflict`) and keeps the newer draft. A save that loaded no draft carries the `publishedVersion` it loaded, and the server accepts it while the draft still holds that version's text. A solo save is refused while a collab room of the deck is open.
- The draft and the published version are two texts. The editor shows "Enregistré" (real time), then the "Publier" button with a dot or the "En ligne" badge depending on whether the draft differs from the published one; ⌘S captures a snapshot of the draft; the catalog carries the same signal on the card for whoever can edit. `/slides/<slug>?draft` shows the draft as it will be published, reserved to whoever can edit.
- A draft holds one Yjs lineage. The server creates it once, from the published version, before the first room of the deck opens, and every later write of the server (solo save, restore, `content:push`, `content-import`, `content-pull`) goes through the room or rewrites the stored draft in that lineage. A tab whose document holds another lineage, kept open across a server restart for example, is refused: the editor turns read-only and offers to reload, or to copy the text of the tab.
- When a new version is pushed, imported or pulled, a draft that held the text of the replaced version takes the text of the new one; a draft with changes not published stays as it is.
