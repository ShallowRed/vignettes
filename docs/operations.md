# Operations

`.env.example` ([here](../.env.example)) describes the settings, and `mise tasks` lists maintenance commands. To run them against a deployed server, put its settings in `mise.<name>.local.toml`, which git ignores, and set `MISE_ENV=<name>`.

A *space* is a team's area, with its own decks and members. Every server has a first space, number 1, and can hold others.

## Installing

Use this repository's Docker image or a Node host such as Scalingo.

- **Run one container only.** Decks being edited are held in its memory.
- **PostgreSQL needs S3.** The server refuses to start without a private bucket for images, themes and frozen decks (fixed copies, explained below).
- **Without a database address, the Docker image uses SQLite**, in `/app/.data`. Keep that folder on a volume, or set an S3 bucket: the image continuously copies the database there and restores it from there. Several spaces require PostgreSQL.
- **Never share a bucket between organisations.** File names do not say which server they come from.
- **HTTPS commits your subdomains.** Browsers are told to require it for two years on every subdomain of both your studio address and your decks address.
- **Several spaces need a wildcard address.** With `NUXT_SPACE_ADDRESSES=1`, point `*.<decks host>` at your server, and give your proxy a certificate for that same name. A certificate authority checks a wildcard certificate through DNS.
- **Your proxy must pass WebSocket connections on both addresses.** The editor runs on your decks address and saves shared drafts through one. If they are blocked there, the editor stays offline.

On Scalingo:

- Do not set a canonical domain. Your decks address is a second domain of the same app, and would be redirected.
- Scalingo queues at most 50 requests per container, then answers 503. One first visit can exceed that. Serve interface files from a second, public bucket, using `NUXT_APP_CDN_URL` and `NUXT_STATIC_S3_*` variables. Deploy right after setting them; a restart is not enough. The server does not start if the bucket lacks files for its version.

## Database

The server updates its tables at startup. Do not skip versions when upgrading: one that removes a column or table relies on the previous one having run.

**A plain `pg_dump` contains no decks, and reports no error.** The database hides them unless a space is named. Make one export per space, changing its number in both places:

```sh
PGOPTIONS="-c vignettes.space=1" pg_dump --enable-row-security \
  --clean --if-exists --format c --no-owner --no-privileges --no-comments \
  --dbname "$NUXT_DATABASE_URL" --file space-1.pgsql
```

### Give your server an owner again

If nobody can sign in as owner any more, run this in your database console, replacing `<login>`:

```sql
begin;
select set_config('vignettes.space', '1', true);
insert into space_members (space_id, user_id, role)
  select 1, id, 'owner' from users where login = '<login>'
  on conflict (space_id, user_id) do update set role = 'owner';
commit;
```

## Run a command on a server

The commands `space-*` and `account-*` come with the server, in `.output/server/commands/`. Start with `space-report`, which lists the spaces with their state and owners; with the name of a space, it also gives the account numbers of its members. Without arguments, the other commands print their usage. In the Docker image, `docker-entrypoint.sh` gives them the settings of the server:

```sh
docker exec <container> docker-entrypoint.sh node .output/server/commands/space-suspension.mjs <name> on "<reason>"
```

When the server is stopped or refuses to start, use a container of its own: `docker compose run --rm <service> node .output/server/commands/…`. With SQLite, always stop the server first, and add `-e NUXT_DATABASE_DRIVER=sqlite`.

When you suspend an account, the command names the teams left without an open owner. Give each another one with `space-owner <name> --owner=github:<username>`, or suspend it.

To give the owner of a suspended space their decks, run `space-export` in a container of its own, so that a large deck does not take the memory of the server. The folder of the host must be empty and belong to the user 1000 of the image:

```sh
install -d -m 700 -o 1000 -g 1000 <folder>
docker compose run --rm --no-deps -v <folder>:/export <service> node .output/server/commands/space-export.mjs <name> /export
```

It writes what the person's own download would give. Delete the folder once you have sent it. The command ends with an error when images are missing, and lists them in `images-manquantes.txt`. With the exit code 137, the container ran out of memory and the export is incomplete: empty the folder and start again with a higher memory limit.

From a checkout, the same commands are `mise run space:suspension` and so on. Take the version that the server runs: a command refuses a database that lacks one of its migrations. The server log does not record commands.

## Answer the report of a deck

With `NUXT_PUBLIC_LEGAL_URL`, readers can report a deck: its **Report** command opens the `report` page of your site, with the address of the deck. In the European Union, the [Digital Services Act](https://eur-lex.europa.eu/eli/reg/2022/2065/oj) sets what you do next (articles 16 to 18):

1. Confirm to the person that you received the report.
2. Read the deck and decide. If it is unlawful or against your terms, suspend its space or the account of its author.
3. Write the reason of the suspension for the person who reads it in the studio: which deck, what is wrong with it, the law or the term it breaks, and how to contest the decision. Name the person who reported it only if you cannot do otherwise.
4. Tell the person who reported it what you decided, and how to contest it.

If you suspect a crime that threatens the life or the safety of a person, tell the police at once. Keep each report for as long as your `report` page says.

## Spaces that people create

With `NUXT_SPACE_SIGNUP=1`, anyone with an account can create a space.

### Create the bucket of the spaces

On PostgreSQL, this requires another private bucket, `NUXT_SPACES_S3_*`, for the images of every space but the first. The main bucket, `NUXT_FROZEN_S3_*`, keeps everything else. The server deletes images in the bucket of the spaces only ([0047](decisions/0047-the-images-of-the-other-spaces-in-their-own-bucket.md)).

- Create it without versioning, in a Scaleway project of its own: a permission covers every bucket of a project.
- Give each server its own: two databases give the same numbers to their spaces.
- Its key needs `ObjectStorageObjectsRead`, `ObjectStorageObjectsWrite`, `ObjectStorageObjectsDelete` and `ObjectStorageBucketsRead`, on that project alone.

If a space other than the first already has images, copy `spaces/` from the main bucket to the new one, set the variables, restart, then copy again for the images sent in between. Delete `spaces/` from the main bucket only once every server that shares it has its own bucket of the spaces and has checked its copy. To go back, make the same two copies the other way.

### Erase what people deleted

People can restore a space or an account for 30 days. After that, the server erases it only if you set `NUXT_SPACE_PURGE`, the number of spaces and accounts it may erase in one run. It runs at 2:20 and 14:20 in the container's time zone.

- Before you turn it on, check that the key of the bucket of the spaces can neither read nor delete in the main one.
- If more are due than this number, the run erases nothing and fails. Look for the cause before you raise the number.
- Set `NUXT_PURGE_HEARTBEAT_URL` to a monitor that alerts when it hears nothing for a day. It receives a `POST` after each run without a failure.
- Lines that start with `[purge]` in the log give the number of each erased space and account.
- Set `NUXT_BACKUP_RETENTION_DAYS` to the longest time your backups keep what was erased, measured in your archive. The privacy page then describes the deletion: an instance whose accounts create spaces sets both variables, since people expect a deletion to erase.

The same run deletes the images that permanently deleted decks left ten days before, in the spaces that are open. People get the room back as soon as they delete the deck, but a space stores at most twice its limit of images, deleted ones included. Without `NUXT_SPACE_PURGE`, the files stay, and a space that reaches this second limit takes no new image.

### Restore a backup without erasing what was restored

A restored database has forgotten which spaces people restored, and which ones you suspended, since the backup. Remove `NUXT_SPACE_PURGE` first, and list what is suspended in the database you replace, since the server log does not say it:

```sql
select id, slug, suspension_reason from spaces where suspension_reason is not null;
select id, login, suspension_reason from users where suspension_reason is not null;
```

Once the backup is restored, run this before the server starts, to give everything deleted 30 more days:

```sql
begin;
update spaces set closing_at = now() where closing_at is not null and purging_at is null;
update users set closing_at = now() where closing_at is not null;
select setval(pg_get_serial_sequence('spaces', 'id'), (select max(id) from spaces) + 1000);
commit;
```

The last statement keeps a new space from taking the number of a space created after the backup, whose images are still in the bucket. Then:

1. Suspend again what your list names, with `mise run space:suspension` and `mise run account:suspension`. If you could not read the old database, find your suspensions elsewhere before you go on.
2. Read the `[security]` lines of the log since the backup. Ask people to restore again, within the 30 days, what they had restored (`space-reopening`, `account-reopening`), and to delete again what they had deleted and not restored (`space-closing`, `account-closing`).
3. Set `NUXT_SPACE_PURGE` again.

Images of an erased space or of a permanently deleted deck stay ten days. An older backup brings the decks back without them.

## Decks and themes sent from files

Decks, themes and images can be kept as files in a folder, `presentations/` or the one `NUXT_CONTENT_DIR` names: `<slug>.md` for a deck, `themes/<name>/` for a theme, `assets/` for images.

Without `--apply`, these commands only show what they would do.

- `mise run content:push -- <slug> --apply` publishes a new version of a deck. If the deck exists, its access settings, folder and any unpublished draft are unchanged.
- `mise run assets:push -- --apply` sends the images to the bucket. `content:push` sends only text.
- `mise run theme:push -- <name> --apply` needs bucket keys. Without them it writes to a local folder, `.themes/`, and still prints "published".

## Freezing a deck

Freezing means serving a fixed copy of a deck, which works without the application. Only a deck in the first space with a *stable address*, which you choose in the deck's settings, can be frozen.

1. You build the copy: `MISE_ENV=<name> mise run freeze -- --pull <slug>`.
2. An owner or editor freezes the deck from its menu in the studio.

If someone publishes the deck in between, the studio refuses and you must build the copy again.

If you use a second, public bucket, a frozen deck's images sit there under a secret address. Anyone who kept that address can still open them after losing access to the deck. To send the copy again under a new address and remove the old files, run this on the machine that built it, with the name of its folder in `.frozen/`:

```sh
MISE_ENV=<name> mise run freeze:push -- <folder> --revoke
```
