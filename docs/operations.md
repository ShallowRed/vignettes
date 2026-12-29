# Operations

An instance is one database, one bucket, or two when accounts create spaces, its domains and its OAuth apps, for one organisation ([0009](decisions/0009-one-instance-per-organisation.md)). It runs as one process ([0004](decisions/0004-one-process-per-instance.md)), from the Docker image of the repository or on a Node platform such as Scalingo.

## Configuration

`.env.example` describes the variables. A production server needs these:

- `NUXT_SESSION_PASSWORD`, the secret of the session cookie.
- The credentials of a GitHub or a Google OAuth app.
- `NUXT_DATABASE_URL`, with `NUXT_DATABASE_DRIVER=postgres`. Its role owns the tables, and is neither a superuser nor `BYPASSRLS` ([0040](decisions/0040-the-database-filters-the-rows-of-a-space.md)).
- `NUXT_FROZEN_S3_BUCKET` and its two keys, for the images, the published themes and the frozen bundles.
- `NUXT_TRUSTED_PROXY_HOPS`, the number of proxies in front of the server, which the rate limits need. The proxy keeps `Host` and sends `X-Forwarded-Proto: https`.

An instance that shows decks to other people also sets `NUXT_PUBLIC_DECKS_URL` and `NUXT_STUDIO_URL`, on two registrable domains ([deck origin](architecture.md#deck-origin)). `NUXT_SPACE_ADDRESSES=1` then lets it serve several [spaces](architecture.md#spaces), and `NUXT_SPACE_SIGNUP=1` lets accounts create theirs, on PostgreSQL and with a [bucket for their images](#create-the-bucket-of-the-spaces). Over https, `Strict-Transport-Security` covers the subdomains of the studio and of the deck address, which must then all answer over https.

### Secrets and settings of a task

A task that reaches a deployed instance, such as `content:push` or `freeze`, reads its settings from a [mise environment](https://mise.jdx.dev/configuration/environments.html): `MISE_ENV=<env>` loads `mise.<env>.local.toml`, which git ignores. Without `MISE_ENV`, it reads `mise.local.toml` and takes the secrets from Infisical, in the environment `prod`, or `staging` with `--staging`.

`INFISICAL_DISABLE = "1"` runs the task on the variables of this file, which replace those of `mise.local.toml`: write every setting of the instance. A value can come from a command, so that a secret stays off the disk:

```toml
# mise.<env>.local.toml
[env]
INFISICAL_DISABLE = "1"
VIGNETTES_REMOTE = "https://<studio>"
NUXT_PUBLIC_DEFAULT_THEME = "dsfr"
NUXT_CONTENT_TOKEN = { value = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_CONTENT_TOKEN') }}", redact = true }
NUXT_FROZEN_S3_BUCKET = "<bucket>"
NUXT_FROZEN_S3_ACCESS_KEY_ID = { value = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_FROZEN_S3_ACCESS_KEY_ID') }}", redact = true }
NUXT_FROZEN_S3_SECRET_ACCESS_KEY = { value = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_FROZEN_S3_SECRET_ACCESS_KEY') }}", redact = true }
# "" for an instance without a static bucket, which also leaves out the publication key.
NUXT_STATIC_S3_BUCKET = "<app>-static"
NUXT_APP_CDN_URL = "https://<app>-static.s3.fr-par.scw.cloud/"
STATIC_PUBLISH_S3_ACCESS_KEY_ID = { value = "{{ exec(command='infisical secrets get STATIC_PUBLISH_S3_ACCESS_KEY_ID --env=prod --path=<folder> --plain') }}", redact = true }
STATIC_PUBLISH_S3_SECRET_ACCESS_KEY = { value = "{{ exec(command='infisical secrets get STATIC_PUBLISH_S3_SECRET_ACCESS_KEY --env=prod --path=<folder> --plain') }}", redact = true }
```

`env-get` fails on a variable the instance does not set, and mise then stops loading the file.

## Docker image

GitHub Actions builds the image on each push to `main` and `staging`, and deploys it to production and to the staging instance.

`docker-entrypoint.sh` reads the secrets from Infisical, or starts the container on its own environment with `INFISICAL_DISABLE=1`. Without `NUXT_DATABASE_URL`, the server runs on a SQLite file, which Litestream replicates to the bucket.

## Scalingo

The Node.js buildpack runs `scalingo-postbuild` of `package.json`, and the `Procfile` starts the server. The commands below run the Scalingo CLI on one application:

```sh
APP=<app>
sc() { scalingo --region osc-fr1 --app "$APP" "$@"; }
```

### Create the application

```sh
scalingo --region osc-fr1 create "$APP"
sc addons-plans postgresql
sc addons-add postgresql <plan>
```

Choose a plan of at least 10 connections: a container opens up to 5, and two run together during a deployment. In the settings of the database, enable "Force TLS connections".

### Create the bucket

The defaults of the app are those of Scaleway Object Storage in `fr-par`; set `NUXT_FROZEN_S3_ENDPOINT` and `NUXT_FROZEN_S3_REGION` for another provider.

1. Create a private bucket for the instances of this organisation alone, since the keys of the images and of the bundles name no instance. The server reads the objects and serves them itself ([0015](decisions/0015-private-bucket-served-by-the-application.md)).
2. Create an IAM application with an API key, and a policy on the project of the bucket with `ObjectStorageObjectsRead`, `ObjectStorageObjectsWrite` and `ObjectStorageBucketsRead`.

### Create the bucket of the spaces

An instance where accounts create spaces keeps the images of every space but the first in a second bucket, `NUXT_SPACES_S3_BUCKET`, whose key may delete ([0047](decisions/0047-the-images-of-the-other-spaces-in-their-own-bucket.md)). For a provider other than Scaleway `fr-par`, set `NUXT_SPACES_S3_ENDPOINT` and `NUXT_SPACES_S3_REGION` too: this bucket takes nothing from the settings of the first.

1. Create a private bucket without versioning, in a Scaleway project of its own: a permission covers every bucket of a project. Each instance has its own bucket, since the spaces of two databases have the same numbers.
2. Create an IAM application with an API key, and a policy on that project alone with `ObjectStorageObjectsRead`, `ObjectStorageObjectsWrite`, `ObjectStorageObjectsDelete` and `ObjectStorageBucketsRead`.
3. When a space other than the first already has images, copy `spaces/` from the first bucket to the second, set the variables, restart, then copy again for the images sent in between. The keys name no instance, so the copy from a shared bucket also takes the images of the other instances.
4. Once every instance that shares the first bucket has its own second bucket, and has checked its copy, delete `spaces/` from the first with an account that has the right to: the server deletes only in the second.

To go back to an instance without these variables, make the same two copies from the second bucket to the first, before and after the restart.

### Set the variables

Create a GitHub OAuth app with the address of the studio as its homepage and `<address>/auth/github` as its callback. Then:

```sh
sc env-set \
  'NUXT_DATABASE_URL=$SCALINGO_POSTGRESQL_URL' \
  NUXT_DATABASE_DRIVER=postgres \
  NODE_EXTRA_CA_CERTS=/usr/share/ca-certificates/Scalingo/scalingo-database.pem \
  NUXT_TRUSTED_PROXY_HOPS=1 \
  NUXT_SESSION_PASSWORD="$(node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))")" \
  NUXT_CONTENT_TOKEN="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"
```

The single quotes keep `$` for Scalingo, which replaces the name with the address of the addon.

Set the credentials of the OAuth app and of the buckets, `NUXT_OWNER_LOGINS` and the optional variables of `.env.example` in the Environment tab, or with `sc env-set --file <file>` from a file outside the repository. Each address of `NUXT_PUBLIC_DECKS_URL` and `NUXT_STUDIO_URL` is a domain of the app. Leave the canonical domain unset, since Scalingo would redirect the deck address to it.

A running container keeps the variables it started with: `sc restart` applies a change.

### Deploy

```sh
sc git-setup
git push scalingo main:main
```

An archive goes through the Scalingo API, for a network where the SSH push fails:

```sh
git archive --format=tar.gz --prefix=vignettes/ -o "${TMPDIR:-/tmp}/vignettes.tar.gz" main
sc deploy "${TMPDIR:-/tmp}/vignettes.tar.gz" "$(git rev-parse --short main)"
```

After the first deployment, keep one container with `sc scale web:1`.

### Serve the app files from a static bucket

The Scalingo router queues at most 50 requests per container and answers 503 beyond, which a first visit can reach. An instance avoids it by serving `_nuxt/`, `_fonts/` and `themes/dsfr/fonts/` from a second, public bucket ([0024](decisions/0024-app-files-from-a-static-bucket.md)).

1. Create the bucket, and an IAM application with an API key for the build.
2. Give the bucket a policy that lets everyone read its objects without listing them, and lets the key of the build write those three folders without deleting. A policy refuses every action it does not allow, yours included.
3. Add a CORS rule that allows `GET` and `HEAD` from the addresses of the studio and of the decks.
4. Set the variables, then deploy at once, since the build and the server both read the address:

```sh
sc env-set \
  NUXT_APP_CDN_URL=https://<app>-static.s3.fr-par.scw.cloud/ \
  NUXT_STATIC_S3_BUCKET=<app>-static \
  NUXT_STATIC_S3_ACCESS_KEY_ID=<key id> \
  NUXT_STATIC_S3_SECRET_ACCESS_KEY=<secret key>
```

The server does not start when the bucket lacks the files of its build. To go back, remove `NUXT_APP_CDN_URL` and deploy.

The files of a published bundle go to this bucket too ([0025](decisions/0025-published-bundle-files-under-a-secret-path.md)). Create an IAM application for them, with `ObjectStorageObjectsRead` and `ObjectStorageObjectsWrite` on the projects of the two buckets, and let it write, delete and list `frozen/*` in the policy of the static bucket. Keep its key in Infisical, as `STATIC_PUBLISH_S3_ACCESS_KEY_ID` and `STATIC_PUBLISH_S3_SECRET_ACCESS_KEY`: the container never publishes.

### Check the instance

- `sc logs --lines 200` shows `Listening on`.
- An account of `NUXT_OWNER_LOGINS` signs in and sees the owner menu.
- A change typed in the editor of one browser appears in another one.
- An image uploaded in a deck is still there after `sc restart`.

## Database

### Migrations and checks at boot

The server applies the pending migrations at boot, and holds the requests until they end. It refuses to start when the database would not keep the spaces apart, and names the cause in its log.

During a deployment, the previous version still serves on the migrated schema, so a migration that removes what it uses ships in a version of its own: deploy each version in turn ([0044](decisions/0044-a-migration-that-removes-ships-in-its-own-version.md)). When a migration fails, deploy the previous version again.

### Export the database

The row security applies to an export too. Name the space in `PGOPTIONS`; an export holds one space, so run it once for each, with its number in both places, and without this variable the file holds no deck:

```sh
PGOPTIONS="-c vignettes.space=1" pg_dump --enable-row-security \
  --clean --if-exists --format c --no-owner --no-privileges --no-comments \
  --dbname "$SCALINGO_POSTGRESQL_URL" --file space-1.pgsql
```

Before you rely on a backup, restore it into an empty database and count its decks, with the same `PGOPTIONS`.

### Give the instance an owner again

When no owner of the first space can sign in, open the console of the database, with `sc pgsql-console` on Scalingo, and make an account an owner:

```sql
begin;
select set_config('vignettes.space', '1', true);
insert into space_members (space_id, user_id, role)
  select 1, id, 'owner' from users where login = '<login>'
  on conflict (space_id, user_id) do update set role = 'owner';
commit;
```

The console answers `INSERT 0 1`, or `INSERT 0 0` when no account has this login. The role applies at the next request.

## Spaces and accounts

The tasks `space:*` and `account:*`, which `mise tasks` describes, administer the spaces and the accounts of the database that `NUXT_DATABASE_URL` names, or of the local one without it. [access.md](access.md) says what they change for the people.

### Erase the closed spaces and accounts

The server erases the spaces and the accounts closed more than `CLOSING_DAYS` ago once `NUXT_SPACE_PURGE` is set, at 2:20 and 14:20 in the time zone of the container ([0048](decisions/0048-the-server-erases-the-closed-spaces-itself.md)).

1. Create the [bucket of the spaces](#create-the-bucket-of-the-spaces), and check that its key can neither read nor delete in the first bucket: the server refuses to start without this bucket on PostgreSQL.
2. Create a heartbeat monitor that alerts when it receives nothing for a day, and set its address in `NUXT_PURGE_HEARTBEAT_URL`. A run without a failure sends it a `POST`.
3. Set `NUXT_SPACE_PURGE` to the number of spaces and accounts that one run may erase, such as `20`, and restart.

When more are to erase, the run erases nothing and fails: read in the log how many, and look for the cause before you raise the number. The log names each erased space and account by its number, on lines that start with `[purge]`.

### Restore a backup without erasing what was reopened

A restored database has forgotten the reopenings and the suspensions made since the backup. Remove `NUXT_SPACE_PURGE` before you restore, then give every closed space and account the whole `CLOSING_DAYS` again, before the server starts on the restored database:

```sql
begin;
update spaces set closing_at = now() where closing_at is not null and purging_at is null;
update users set closing_at = now() where closing_at is not null;
select setval(pg_get_serial_sequence('spaces', 'id'), (select max(id) from spaces) + 1000);
commit;
```

The images of an erased space stay `MEDIA_KEPT_DAYS` after its rows: an older backup brings its decks back without them. The last statement keeps a new space away from the number of a space created after the backup, whose images are still in the bucket. Suspend again the spaces and the accounts suspended since the backup, which the lines `[security]` of the log name, then set `NUXT_SPACE_PURGE` again.

## Content

The database holds the decks. The content directory, `presentations/` by default (`NUXT_CONTENT_DIR`), holds what an instance keeps in files, often in a repository of its own:

- `<slug>.md`, decks to import, with `registry.yml` for their aliases;
- `themes/<name>/`, the themes of the organisation;
- `assets/images/`, `assets/backgrounds/` and `assets/pictograms/`, served under `/images`, `/backgrounds` and `/pictograms`.

An author sends a deck with its images with [the command line](../packages/cli/README.md). The tasks below serve the person who runs an instance. Without `--apply`, they print what they would do. `--staging` targets the staging instance, for every task but `assets:push`.

```sh
mise run content:push -- <slug>[,<slug>] --apply # publish decks of the directory on the instance
mise run content:pull -- <slug>[,<slug>] --apply # copy their published version into the local database
mise run theme:push -- <name>[,<name>] --apply   # publish themes, which the instance reads within a minute
mise run assets:push -- --apply                  # publish the assets of the directory
mise run theme:rename -- <from> <to> --apply     # rename a theme in every version, draft and snapshot
```

`content:push` creates a deck in the folder of its `project` key, or of `--folder <path>`, and the folder must exist. A deck that exists keeps its access, its folder, and a draft that holds unpublished changes.

## Publish a frozen bundle

Freezing a deck takes two gestures ([0027](decisions/0027-freezing-a-deck-in-two-gestures.md)). First, the person who runs the instance builds and publishes the bundle, from an up-to-date checkout of `main`:

```sh
MISE_ENV=<env> mise run freeze -- --pull <slug>
```

`--storybook <dir>` embeds the built Storybook of a deck that shows stories; `mise tasks info freeze` lists the other flags. One build runs at a time in a checkout, since it replaces `.output/`.

When the upload fails, the task prints the `freeze:push` command that sends the bundle again. With `--revoke`, it also removes the files of the previous publication, for a person who loses access to the deck.

Then an owner or an editor freezes the deck, from its menu in the studio or with the command the task prints:

```sh
npx vignettes freeze <slug> --bundle <bundle> --instance <address>
```

The instance refuses the freeze when the bundle holds another text than the published version.
