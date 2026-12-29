# API routes

The Nitro server lives in `server/` at the repository root (`srcDir` is `src/`). `server/api/**` answers under `/api/**`, `server/routes/**` under `/`, `server/middleware/**` runs on every request, and `server/utils/**` holds the adapters (session, access gate, stores, collaboration).

Every route resolves the actor from the session cookie, from the view pass on the deck origin where `shared/origins/routes.ts` marks the route `both`, and from a personal token on the routes listed under [Personal tokens](#personal-tokens). Roles are `anonymous | viewer | editor | owner`; `owner` and `editor` are privileged. Deck statuses are `public | private | semi-private | draft`. One gate, `gateDeckAccess` in `server/utils/access.ts`, decides reads on a deck; `assertCanEditDeck`, `assertCanShareDeck`, `assertPrivileged`, `assertOwner`, `assertCanCreateInProject` and the comment guards decide writes and deck-circle reads. The pure decision functions are in `shared/access`, documented in [access-matrix.md](access-matrix.md). A `sharer` of a deck is whoever may edit it (`canShare`).

## Catalog

| Route | Access | Effect |
|-------|--------|--------|
| `GET /api/presentations` | any | Decks the actor may list, with status, project, theme, grants summary, and the unpublished-changes flag; a token receives the fields of `TOKEN_LIST_FIELDS` of `shared/presentations/list-item.ts` |
| `GET /api/projects` | any | Project folders the actor may see, subfolders included with their `parent`; privileged actors see every folder; `canCreateDeck` says whether the actor may create a deck in each one |
| `GET /api/presentations/:slug` | gate | The published version of a deck; `?draft` returns the draft to actors who may edit it, the live text of an open collab room included, with its `stamp` and the id of the published version in `publishedVersion`, which a solo save sends back |
| `GET /api/presentations/:slug/markdown` | gate | The Markdown of the published version as a `<slug>.md` attachment; `?draft` returns the draft, the live text of an open collab room included, to actors who may edit the deck |
| `GET /api/templates` | any | The ids of the templates a new deck starts from, the default one first |
| `GET /api/pictograms` | signed in | The pictograms a deck can name, of the application and of the content directory, which the editor completes on `picto` |
| `GET /api/themes/version-gaps` | signed in | The published themes compiled with other theme packages than the instance's, which the editor flags on a deck in one of them |
| `GET /api/p/:alias` | gate | Resolve a directory alias: live decks return their published markdown, frozen ones the bundle URL |
| `POST /api/presentations/:slug/unlock`, `POST /api/p/:alias/unlock` | gate | The password of a semi-private deck, in the body `{ password }`; the right one sets the unlock cookie of the deck |

## Deck lifecycle

A route that adds a deck to a space at its limit of decks answers `400`, with `deck-limit` in `data.reason` and the limit in `data.limit`: the creation, the copy, a save or a share at a free address, and `POST /api/content/push`, which then writes none of the decks sent.

| Route | Access | Effect |
|-------|--------|--------|
| `POST /api/presentations` | privileged, creation right on the project | Create a deck from a template (`template`, `title`, `theme`) or from a Markdown file (`raw`), whose frontmatter gives the title and the theme; a refused frontmatter answers 400 with the key in `data.issues`. The route writes the chosen folder in the draft's frontmatter and removes `status`, which the row holds. A `400` refuses a folder path, top-level or subfolder, that names no live folder. A `409` with `name-taken` refuses a slug that is the alias of another deck |
| `POST /api/presentations/:slug/duplicate` | may edit, creation right on the folder | Copy the deck as a new draft: a variant of its family, or the edition replacing it. The copy keeps the access of the source for a privileged account, and is private without a password for another (`copyAccess`). A `409` with `name-taken` refuses a slug that is the alias of another deck |
| `PUT /api/presentations/:slug` | may edit | Save the markdown as the draft, and keep it as a snapshot; the body `{ raw, stamp?, publishedVersion?, draftDigest? }` names the draft or the version the save loaded, and a `409` refuses a save over a newer draft or while a collab room is open. `draftDigest` is the SHA-256 of the draft the save loaded, in lowercase hexadecimal, or `null` without a draft: a `409` refuses the save when the stored draft has another digest, and the answer repeats `draftDigest`. A slug with no deck answers `404` |
| `POST /api/presentations/:slug/publish` | may edit | Persist the draft as a new immutable version and point readers to it; the optional body `{ digest }`, the SHA-256 of the text to publish in lowercase hexadecimal, makes a `409` refuse the publication when the draft, an open collab room included, holds another text, and the answer repeats `digest`; `{ expectedPublished }`, the SHA-256 of the published text the client read or `null` when there was none, makes a `409` refuse the publication when the published version is another one, a version published while this publication runs included, and the answer repeats it; the server reads the draft before it writes, and a version published during that reading makes a `409` (`data.conflict`) refuse the publication, whatever the body holds; a `400` refuses a draft that holds an error of `checkDeck`, and lists each one in `data.problems` by its `code`, `line` and `column`, or one the server cannot read, with the code `deck-too-heavy` ([0036](decisions/0036-the-server-reads-the-decks-in-a-thread.md)); a `429` refuses an account that already has two decks read, or used up its time of slow readings; a `503` with `Retry-After` says that the server did not read the draft in 25 s; the answer carries `keptPrivate` when the text asks for a status that the space does not allow |
| `GET /api/presentations/:slug/history` | may edit | The published versions and the draft snapshots, newest first, with the version readers see marked |
| `GET /api/presentations/:slug/versions/:id` | may edit | One published version with its markdown |
| `POST /api/presentations/:slug/versions/:id/restore` | may edit | Copy a version into the draft, through the open collab room when there is one; readers keep the current version until the next publish, and the replaced draft stays as a snapshot |
| `POST /api/presentations/:slug/snapshots` | may edit | Keep the draft as it is now, with an optional label; labelled snapshots are never pruned |
| `GET /api/presentations/:slug/snapshots/:id` | may edit | One draft snapshot with its markdown |
| `POST /api/presentations/:slug/snapshots/:id/restore` | may edit | Copy a snapshot into the draft; the replaced draft stays as a snapshot |
| `DELETE /api/presentations/:slug` | owner | Move the deck to the trash; refused while a collaboration session is open |
| `PATCH /api/admin/decks/:slug` | privileged, a `write` token included | Edit catalog and access metadata (status, project, password, alias, family, variant, replacement) of a deck whose row is `managed`; a `404` answers a slug without a row, a row that is not `managed` and a trashed deck. A token changes the fields of `TOKEN_META_FIELDS` of `shared/presentations/requests.ts` (project, alias, family, variantLabel, supersededBy), and a `403` refuses it `status` and `accessPassword`; the answer to a token holds the slug and these fields, and a session receives the row. `?dry-run` runs every check and answers the row the deck would have, without writing nor logging, and with the stored password hash. A change of status writes a `[security] deck-status-change` line and a change of folder a `[security] deck-folder-change` line, each with the value before and after, and the other fields written, the password apart, write a `[catalog]` line that names the account and the fields; the title and the theme come from the frontmatter at each publication; a family stays inside one folder and a replacement never loops; a `400` refuses a move to a folder path that names no live folder. The body is strict: a `400` refuses `lifecycle`, `frozenBundle` and any other key except `unlisted`, which the route ignores, and the freeze routes below write the lifecycle. A `409` refuses a change of the alias of a frozen or archived deck (`frozen`) and, with `name-taken`, an alias that is the slug, the alias or the bundle name of another deck, or that would give the alias directory a second entry with the bundle name of this deck; a `409` with `space-private` in `data.reason` refuses a status other than `private` and a password in a space that does not publish |
| `POST /api/presentations/:slug/freeze` | privileged, a `write` token included | Freeze the deck on a bundle already built and published: `/p/<alias>` then serves the bundle, and its editors cannot edit it. The optional body `{ bundle?, archive? }` names the bundle, by default the first of the bundle of the deck, its alias and its slug whose bundle holds the page of the deck, and `archive: true` archives the deck, which also leaves the public catalog. The freeze moves a frozen deck to archived with `archive: true`, and an archived deck to frozen without it. The answer is `{ slug, lifecycle, frozenBundle }` |
| `POST /api/presentations/:slug/unfreeze` | privileged, a `write` token included | Make a frozen or archived deck live and editable; the deck keeps `frozenBundle` for the next freeze. The answer is `{ slug, lifecycle, frozenBundle }` |
| `POST /api/media?deck=:slug` | may edit | Upload an image; the response gives its `/media/<hash>.<ext>` URL, and the deck is keyed to the image so the serving route knows who may see it; a refusal answers 415 for a format outside PNG, JPG, WEBP, GIF, SVG and AVIF, 413 above 10 MB, 413 with `space-full` when the image would take the space past its limit, given in bytes in `data.limit`, and 503 when the storage fails, with the cause in its message and in `data.reason` |

The freeze, the unfreeze and the metadata patch answer a refusal with a `409` whose `data.reason` holds a code of `LIFECYCLE_REFUSALS` (`@vignettes/core/lifecycle-refusals`), but the freeze of a deck outside the first space, whose `409` has no code:

- `no-alias`: the deck has no alias, so `/p/` cannot lead to its bundle;
- `no-bundle`: the bundle holds no page `slides/<slug>--standalone/index.html`;
- `unpublished`: the instance has a static bucket, and the bundle has no publication mark with a `base` ([0025](decisions/0025-published-bundle-files-under-a-secret-path.md));
- `stale`: the `source/<slug>.md` of the bundle is missing or differs from the published version, or the deck has no published version;
- `name-taken`: another deck of the alias directory, trashed decks included, answers to this name by its bundle name, its slug or its alias;
- `already`: the deck is in the requested state;
- `not-frozen`: the unfreeze of a live deck;
- `changed`: the published version or the lifecycle changed between the reading and the writing;
- `frozen`: the change of the alias of a frozen or archived deck by the metadata patch.

Each accepted freeze and unfreeze writes a `[security] deck-lifecycle-change` line with the actor, the deck, the lifecycle before and after, and the bundle. [0027](decisions/0027-freezing-a-deck-in-two-gestures.md) records why the lifecycle of a deck changes through these two routes.

## Comments

Every comment route answers on both the studio origin and the deck origin (`__Host-view_pass`), and never reveals a deck outside its explicit circle: an anonymous request receives 401, a signed-in account outside the circle receives 404, and an absent, trashed or unpublished deck receives 404. A frozen or archived deck allows reads and refuses writes with 403. Comment writes are limited to 60 actions per account every 10 minutes (429).

| Route | Access | Effect |
|-------|--------|--------|
| `GET /api/presentations/:slug/comments` | deck circle, a `read` token included | List comment threads of the published deck (`?status=open\|resolved\|all`, default `all`), with `currentVersionId`, `currentVersionNumber` and server-computed `canResolve`, `canEdit` and `canDelete` flags |
| `POST /api/presentations/:slug/comments` | deck circle on a live published deck | Create a thread anchored to a published version (default current), slide and optional `StoryFrame` or point; refuses coordinates on an iframe frame and unsafe `frameSrc` values with 400, and answers 409 (`limit-reached`) at 500 threads |
| `PATCH /api/presentations/:slug/comments/:id` | deck editor or thread author on a live published deck, a `write` token included (status only) | Set thread status (`open` or `resolved`), or reposition its anchor (`anchor`, optional `versionId`) from a browser session |
| `POST /api/presentations/:slug/comments/:id/replies` | deck circle on a live published deck, a `write` token included | Append a reply to a thread; answers 409 (`limit-reached`) at 100 messages |
| `PATCH /api/presentations/:slug/comments/:id/replies/:messageId` | message author on a live published deck | Edit a message body |
| `DELETE /api/presentations/:slug/comments/:id/replies/:messageId` | message author or global `owner` on a live published deck | Delete a message, and the thread with its last one (`{ deleted: true, deletedThread, message }`); a root message (`min(id)`) that has replies stays without its text and its author, with `deletedAt`, and `message` holds it |

## Projects

A folder is named by its path, `folder` or `folder/subfolder`. In a route, `:slug` is that path with its `/` encoded as `%2F`.

| Route | Access | Effect |
|-------|--------|--------|
| `POST /api/admin/projects` | privileged, a `write` token included | Create a folder from `{ title, parent?, slug? }`, as a subfolder of `parent`, a live top-level folder, when given; its segment is `slug`, else one derived from the title; a `400` refuses a parent that is unknown, trashed or a subfolder, a `409` a path already taken, trashed folders included; a `[catalog]` line names the folder and the account |
| `PATCH /api/admin/projects/:slug` | privileged | Rename, recolor, reorder, or change the path, given whole in `slug`; a path change cascades to the subfolders, the decks and the grants; a `400` refuses a new path under another parent, a `409` a new path or a renamed subfolder path already taken |
| `DELETE /api/admin/projects/:slug` | owner | Move the folder, its subfolders and their decks to the trash; refused while a collaboration session is open on one of those decks |

## Trash

| Route | Access | Effect |
|-------|--------|--------|
| `GET /api/admin/trash` | privileged | Trashed folders whose parent is live, each with its trashed subfolders and the deck count of its subtree, and the trashed decks whose folder is live |
| `POST /api/admin/trash/decks/:slug/restore` | privileged | Restore a deck |
| `POST /api/admin/trash/projects/:slug/restore` | privileged | Restore a folder and its subtree, the subfolders and decks trashed before it included; a `409` refuses a subfolder whose folder is in the trash |
| `DELETE /api/admin/trash/decks/:slug` | owner | Erase a deck permanently: grants, aliases, draft, versions |
| `DELETE /api/admin/trash/projects/:slug` | owner | Erase a trashed folder, its subfolders and their trashed decks; a deck restored on its own moves to the parent folder, or out of any folder |

## Sharing

| Route | Access | Effect |
|-------|--------|--------|
| `GET /api/admin/decks/:slug/permissions` | sharer | Grants on a deck |
| `POST /api/admin/decks/:slug/permissions` | sharer | Grant `editor` or `viewer` on a deck to an account named by its provider handle, invited when it is not a member of the space; 30 invitations and shares per person every 10 minutes |
| `PUT /api/admin/decks/:slug/permissions/:userId` | sharer | Grant `editor` or `viewer` on a deck, with an optional expiry; a sharer other than the owner changes a listed grant, never their own, within the bounds of [access-matrix.md](access-matrix.md#grants-targeted-escalation) |
| `DELETE /api/admin/decks/:slug/permissions/:userId` | sharer | Revoke a deck grant, their own included |
| `GET /api/admin/projects/:slug/permissions` | owner, or a sharer of `?deck=<slug>` whose decks these grants open | Grants on a top-level folder |
| `PUT /api/admin/projects/:slug/permissions/:userId` | owner | Grant `editor` or `viewer` on every deck of a top-level folder and of its subfolders |
| `DELETE /api/admin/projects/:slug/permissions/:userId` | owner | Revoke a folder grant |

A grant never lowers what the global role already allows; `strongerGrant` in `shared/access` folds deck and project grants into the actor's effective right. Folder grants are set on a top-level folder: the three folder routes answer `400` for a subfolder path.

## Accounts

| Route | Access | Effect |
|-------|--------|--------|
| `GET /api/admin/users` | owner | Every member of the space, its role there, and without `NUXT_SPACE_ADDRESSES` its last login and its number of active personal tokens |
| `POST /api/admin/users/invite` | owner | Invite a person by their provider handle, `{ provider, handle, role?, folder? }`: a `viewer` by default, who may get the right to read a top-level folder; the answer gives their role in the space, and `joined: false` for a member, whose role and grants stay; `404` for a folder that the space does not have; counted with the shares |
| `PATCH /api/admin/users/:id` | owner | Change the role of a member of the space, `viewer` alone in a personal space, and, without `NUXT_SPACE_ADDRESSES`, end its sessions; an owner cannot change their own; `409` (`last-owner` in `data.reason`) when the space would keep no owner whose account is open |
| `DELETE /api/admin/users/:id` | owner | Remove the account of a member, its grants and its personal tokens; with `NUXT_SPACE_ADDRESSES`, take the member out of the space with its grants there, and `mise run account:remove` deletes an account; refused for yourself and for owners; `409` as for a change of role |
| `DELETE /api/admin/users/:id/tokens` | owner | Revoke every active personal token of a member; 403 with `NUXT_SPACE_ADDRESSES`, where a token acts in every space of its account |

## Spaces

`POST /api/spaces`, `GET /api/spaces` and the routes that close or leave answer 404 without `NUXT_SPACE_SIGNUP`; the other ones need `NUXT_SPACE_ADDRESSES`. A space the account has not joined answers 404.

| Route | Access | Effect |
|-------|--------|--------|
| `GET /api/spaces` | session | What the account may still create: whether it has a verified address and a personal space, and how many spaces it has created |
| `POST /api/spaces` | session | Create a space `{ kind, slug, title }`, `personal` or `team`, that the account owns; the refusal gives its reason in `data.reason`: `400` `space-name-invalid`, `409` `space-name-taken` or `personal-space-exists`, `403` `email-unverified` or `too-many-spaces`; 20 attempts per account every ten minutes |
| `POST /api/spaces/:id/close`, `/reopen` | owner of the space | [Close](access-matrix.md#closing) the space, or open it again; `403` `first-space` or `space-suspended` |
| `POST /api/spaces/:id/leave` | member of the space | Leave the space, whose decks stay; `409` `last-owner` for its only open owner |
| `GET /api/spaces/:id/archive` | owner of the space | A zip file of the decks of a closed space, trash included, each as its own download gives it, with the images its text names in another way in a folder `<slug>.images/`; `409` for an open space, `403` for a suspended one, whose suspension also stops an archive at its next deck; past five downloads in ten minutes, during another one or during two others on the instance, a `303` to the page of the account, which says to try again |
| `GET /api/account` | session | The account, open or closed, and its spaces, with `soleOwner` where it is the only open owner and `closedItself` where a person closed the space itself |
| `POST /api/account/close` | session | Close the account and its personal space; `409` `sole-owner` or `403` `space-suspended`, with the spaces in `data.spaces` |
| `POST /api/account/reopen` | session | Open again an account its person closed |

## Session

A session ends eight hours after the login, or after two hours without a `GET` request whose response is not cached publicly (`runtimeConfig.session` in `nuxt.config.ts`). A logout ends every session of the account, and so does a change of role without `NUXT_SPACE_ADDRESSES`. The server checks the session and the edit right of an open collaboration socket again at its first message 30 seconds or more after the last check, and closes a socket that lost the right. The messages of the socket do not count as requests.

| Route | Effect |
|-------|--------|
| `GET /api/auth/session` | The current user, or `null`, and the resolved role; for an owner or an editor, whether the space publishes, in `publishes`; with `NUXT_SPACE_ADDRESSES`, the space of the address and the spaces of the account, with its role in each, its kind, whether it is suspended and, for a closed one, the date it reopens until; with `NUXT_SPACE_SIGNUP`, `opensSpaces`; for a suspended account, a visitor with the reason in `suspension`, and for a closed one, a visitor with the date it reopens until in `closingUntil` |
| `GET /api/auth/providers` | The OAuth providers this deployment has credentials for |
| `GET /api/auth/deck?page=<path>` | Whether the signed-in account may open the deck of this page, with its password when it has one; 404 for a deck closed to the account and for a page that names no deck, 401 for a visitor |
| `GET /auth/github`, `GET /auth/google` | OAuth handlers, which keep the address the provider has verified (`users.email`); with `NUXT_SPACE_SIGNUP`, GitHub is asked for the right to read it (`user:email`), and the login succeeds without it; the role comes from `NUXT_OWNER_LOGINS` and `NUXT_EDITOR_LOGINS`, for a Google address once Google has verified it, and other handles become `viewer`; with `NUXT_SPACE_ADDRESSES`, those two give a role in the first space alone, and another login creates an account without a space |
| `POST /auth/logout` | End every session of the account and clear the cookie, then lead to the page `redirect` of the body, or to the home page; another method answers 405 |
| `GET /auth/dev-login?role=<role>` | Development only: sign in as a given role in the first space |
| `POST /api/admin/hash-password` | Hash a password for a semi-private deck |

## Collaboration and assets

| Route | Effect |
|-------|--------|
| `GET /collab` (WebSocket) | Hocuspocus endpoint; the connection is pinned to one deck and checked against the same edit right as `PUT`, when it opens then every 30 seconds |
| `GET /media/<hash>.<ext>` | Uploaded image, streamed from object storage or the local `.media/` directory, with the visibility of the decks referencing it; a visitor who may open none of them gets a 404, as does an image no deck references |
| `GET /frozen/<bundle>/...` | Asset of a frozen bundle, served after `gateDeckAccess` on the bundle's deck; 404 outside the first space |
| `GET /themes/<name>.css`, `GET /themes/<name>/assets/...` | Tenant theme files streamed from object storage; the application's own themes are static files served before this route |
| `GET /images/...`, `GET /backgrounds/...`, `GET /pictograms/...` | Deck assets of the content directory, from object storage on a deployment or from `presentations/assets/` in development; files the application ships under `public/` with the same prefix are static and served first. `/images` answers 404 outside the first space |
| `POST /api/admin/themes/reload` | Owner of the first space: re-read the published tenant themes at once, and list the themes compiled with other theme packages than the instance's |

## Acceptance kit

| Route | Access | Effect |
|-------|--------|--------|
| `GET /api/recette/status` | owner, or a persona holding the pass | State of the `recette-*` data set |
| `POST /api/recette/seed` | owner | Reset the data set |
| `POST /auth/recette`, body `as=<persona>` | pass | Open the app as a persona |
| `GET /api/recette/branch` | owner, or a persona holding the pass | The branch, its recette with the captures of its questions and the state of the worktree, in development only |
| `POST /api/recette/branch` | owner, or a persona holding the pass | Replace the trial decks of the branch recette with their file, in development only |
| `GET /api/recette/captures/<subject>/<id>-<width>.png` | owner, or a persona holding the pass | A capture of a question of the branch recette, in development only |

The kit answers in the first space alone, when `NUXT_RECETTE_ENABLED=1` or the app runs in development, and 404 otherwise. See [recette-staging.md](recette-staging.md).

## Content scripts

| Route | Access | Effect |
|-------|--------|--------|
| `POST /api/content/push` | content token, or privileged | `content:push`: publish stubs of the content directory, or say what it would do; a new deck takes its access axes from the frontmatter, a known one keeps them; a `folder` files a created deck there and sets its `project` key, and refuses a known deck filed elsewhere; a republished deck reports its draft in `draft`: `updated`, `kept` when it holds changes not published, `none` without a draft, `failed`; a created deck is `live`, and a `registry` entry writes the alias only; a frozen or archived deck of the batch is left as it is with the action `frozen`, as a trashed one is with `trashed`; a `409` with `name-taken` in `data.reason` refuses an alias that is the slug, the alias or the bundle name of another deck, a deck created in the batch included, an alias that would give the alias directory a second entry with the same bundle name, and a created slug that is the alias of another deck; a `409` with `data.conflict` refuses the whole push when the published version of one of its decks changes while the server reads them; a `400` refuses the whole push when a created or republished deck holds an error of `checkDeck` or is too heavy to read (`deck-too-heavy`), and lists them by slug in `data.problems`; a `429` refuses an account that already has two readings, or used up its time of slow readings; a `503` with `Retry-After` says that the server did not read every deck in 25 s; in a space that does not publish, each deck it creates or republishes turns private and loses its password, with `keptPrivate` when its text asks for another status |
| `GET /api/content/decks?slugs=<slug>[,<slug>]` | content token, or privileged | `content:pull`: the catalog axes, with the status the space serves, and the published markdown of live decks; the access password column stays on the instance, and a hash written in the frontmatter travels with the markdown |
| `POST /api/content/theme-rename` | content token, or privileged | `theme:rename`: rename a theme in the `theme` column, the published versions, the snapshots and the drafts of the decks declaring it, in one transaction, or say which decks it would rewrite |

## Personal tokens

A personal token lets the command line and the scripts act as an account without a browser session. A request carries `Authorization: Bearer vgt_…`; `getActor` reads it, refuses an unknown, revoked or expired token with 401, and answers 403 for a [suspended](access-matrix.md#suspension) or [closed](access-matrix.md#closing) account, on a route outside `TOKEN_ROUTES` of `server/utils/personal-token.ts` or beyond the token's scope. The token acts with the rights of its account, its role capped at `editor`, as [access-matrix.md](access-matrix.md#personal-tokens) describes.

| Route | Access | Effect |
|-------|--------|--------|
| `GET /api/tokens` | session | The tokens of the account, newest first, with their state: active, revoked or expired |
| `POST /api/tokens` | session | Create a token `{ name, scope, days }`: `read` or `write`, 90 days by default, 365 at most; the response carries the secret, and the server shows it only in this response; 10 per account every hour |
| `DELETE /api/tokens/:id` | session | Revoke an active token of the account; remove a revoked or expired one from its list |
| `GET /api/tokens/current` | token | The account, its role as the token applies it, the name, prefix, scope and expiry of the token; with `NUXT_SPACE_ADDRESSES`, the space that the address names and the spaces that the account has joined, a pending invitation left out, with the role the token applies in each |
| `DELETE /api/tokens/current` | token | Revoke the token of the request |

The routes that accept a token, with the scope each one requires:

- `read`: `GET /api/tokens/current`, `DELETE /api/tokens/current`, `GET /api/projects`, `GET /api/presentations`, which gives a token the fields of `TOKEN_LIST_FIELDS` of each deck, `GET /api/presentations/:slug` (`?draft` included), `GET /api/presentations/:slug/comments`, `GET /api/presentations/:slug/markdown`, `GET /api/content/decks`, `GET /media/**`, which serves an uploaded image to a token whose account reads a deck the media index keys it to.
- `write`, which includes `read`: `POST /api/presentations`, `PUT /api/presentations/:slug`, `POST /api/presentations/:slug/comments/:id/replies`, `PATCH /api/presentations/:slug/comments/:id`, `POST /api/presentations/:slug/publish`, `POST /api/media`, `POST /api/presentations/:slug/freeze`, `POST /api/presentations/:slug/unfreeze`, `POST /api/content/push`, `POST /api/content/theme-rename`, `POST /api/admin/projects`, which creates a folder for an account of the owner or editor role, `PATCH /api/admin/decks/:slug`, which files a deck for an account of the owner or editor role.

The server answers 429 after 20 invalid tokens from one client address in 10 minutes, the address that `clientAddress` (`server/utils/client-address.ts`) reads, and after 300 requests with one token in 5 minutes. The security log records each creation and revocation on a `[security] token-creation` or `token-revocation` line, a `[token]` line records each refused token, and each of these lines names the token by its prefix. The `[api]`, `[content]` and `[catalog]` lines add that prefix to the login.

## Password-protected decks

When a semi-private deck is requested without its cookie, the gate answers 401 with `{ requiresPassword: true }`; the deck page redirects to `/unlock/:slug`, which posts the password to the `unlock` route of the deck and receives the `access_<space>_<slug>` cookie, with the `__Host-` prefix in production, for 24 hours.

## Content token

`NUXT_CONTENT_TOKEN` lets a script reach the first space of an instance without a browser session. `Authorization: Bearer <token>` is accepted as an `editor` actor by the markdown write path, `PUT /api/presentations/:slug`, `POST /api/presentations/:slug/publish` and `GET /api/presentations/:slug?draft`, which `scripts/content-import.ts --remote` uses, and by the content script routes above. Every other guard ignores it. A personal token of an account with the editor or owner role reaches the same routes.

## Response headers

Every response carries `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and a `Content-Security-Policy` limited to `frame-ancestors 'self'`, `base-uri 'self'`, `object-src 'none'` and `form-action 'self'`: the `/**` route rule of the studio layer sets them, from `server/utils/security-headers.ts`. The studio frames its own pages; to let another site frame a deck, add its origin to `frame-ancestors` in `BASE_DIRECTIVES` of that file. `/media` serves an SVG with its own sandboxing policy and as an attachment. A request received over https, directly or through a proxy that sets `X-Forwarded-Proto`, gets `Strict-Transport-Security: max-age=63072000; includeSubDomains`, which a proxy that sets its own value replaces. An instance served at the root of a domain applies it to every subdomain of that domain, and each of them must then answer over https.

A rendered page replaces that policy with the one `pagePolicy` writes, `default-src 'self'` at its base. Its `connect-src` adds the origins of the telemetry services of the instance: `NUXT_PUBLIC_UMAMI_HOST` when one of its websites is set, and `NUXT_PUBLIC_ERROR_TRACKING_DSN`. Its scripts are the build's files and the inline scripts of the renderer, which carry a nonce drawn for the response; a script written in a deck's Markdown has no nonce, and the browser blocks it. The speaker view of Reveal writes its inline script into a blank window that takes this policy. `localizedNotes` translates that page into the language of the deck, and `SPEAKER_VIEW_SCRIPT_HASHES` allows the script of each language; a unit test fails when an update of reveal.js or of the deck messages changes one of them. `'unsafe-eval'` lets zod try `new Function` when it builds its first object schema, as `#shared/access` loads; `z.config({ jitless: true })` would come after that. Frames, images and media accept any https origin, since a deck embeds any page and the editor previews the deck as it is typed, and any port of `http://localhost` and `http://127.0.0.1`, for a Storybook or a page served on the presenter's machine. A deck that embeds another http page or image shows an empty frame or a missing image, and the browser console names the blocked address.

## Request bodies

A request body above 2 MB answers 413, and above 11 MB for `POST /api/media`. A chunked body, which declares no `Content-Length`, answers 411.

## Requests from another origin

A request other than `GET`, `HEAD` and `OPTIONS` that does not carry the content token or a valid personal token, and the upgrade of `/collab`, answer 403 when they do not come from a page of the instance: `Origin` must equal the address of the request, or, when the browser sends no `Origin`, `Sec-Fetch-Site` must be `same-origin`. The server builds that address from `Host` and `X-Forwarded-Proto`, as nuxt-auth-utils builds the OAuth callback, and never reads `X-Forwarded-Host`. Configure the proxy to keep `Host` and to send `X-Forwarded-Proto: https`, one value; any other value refuses every write with 403.
