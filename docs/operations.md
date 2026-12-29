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
