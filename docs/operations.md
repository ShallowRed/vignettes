# Operations

An instance is one database, one bucket, its domains and its OAuth apps, for one organisation ([0009](decisions/0009-one-instance-per-organisation.md)). It runs as one process ([0004](decisions/0004-one-process-per-instance.md)), from the Docker image of the repository or on a Node platform such as Scalingo.

## Configuration

`.env.example` describes the variables of an instance, except those of the optional [static bucket](#serve-the-app-files-from-a-static-bucket). A production server needs these:

- `NUXT_SESSION_PASSWORD`, the secret of the session cookie.
- The credentials of a GitHub or a Google OAuth app. The login page shows the providers that have credentials.
- `NUXT_DATABASE_URL`, a PostgreSQL server, with `NUXT_DATABASE_DRIVER=postgres`, which stops the start when the address is missing. The role of the address owns the tables, and is neither a superuser nor `BYPASSRLS` ([0040](decisions/0040-the-database-filters-the-rows-of-a-space.md)).
- `NUXT_FROZEN_S3_BUCKET` and its two keys, for the uploaded images, the published themes and the frozen bundles. A production server on PostgreSQL stops at boot without them.
- `NUXT_TRUSTED_PROXY_HOPS`, the number of proxies in front of the server. The rate limits count by the address it gives. The proxy keeps `Host` and sends `X-Forwarded-Proto: https`, since the server refuses the writes whose origin differs from the address these headers give.

An instance that shows decks to other people sets `NUXT_PUBLIC_DECKS_URL` and `NUXT_STUDIO_URL`, two addresses on two registrable domains ([deck origin](architecture.md#deck-origin)). `NUXT_SPACE_ADDRESSES=1` then lets it serve several [spaces](architecture.md#spaces).

### Secrets and settings of a task

A task that reaches a deployed instance, such as `content:push` or `freeze`, reads its settings from a [mise environment](https://mise.jdx.dev/configuration/environments.html): `MISE_ENV=<env>` loads `mise.<env>.local.toml`, which git ignores. Without `MISE_ENV`, it reads `mise.local.toml` and takes the secrets from Infisical, in the environment `prod`, or `staging` with `--staging`.

- `VIGNETTES_REMOTE` is the address of the instance, and `VIGNETTES_STAGING_REMOTE` the one `--staging` names.
- `NUXT_CONTENT_TOKEN` is the [content token](access.md#content-token) of the instance.
- `INFISICAL_DISABLE = "1"` runs the task on the variables of the file. `scripts/with-secrets.sh` refuses a task that sets `MISE_ENV` without it, since Infisical would add the secrets of another instance.

A value can come from a command, so that a secret stays off the disk ([templates](https://mise.jdx.dev/templates.html)), and `redact = true` hides it in the output:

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

The variables of this file replace those of `mise.local.toml`, whose other variables still apply: write every setting of the instance. `env-get` fails on a variable the instance does not set, and mise then stops loading the file.

## Docker image

GitHub Actions builds the image on each push to `main` and `staging`, publishes it to GHCR and deploys it over SSH, production from `main` and the staging instance from `staging`. A push that changes only documentation or the site builds no image. The image holds the code, and the content stays in the database.

`docker-entrypoint.sh` reads the secrets from Infisical with a machine identity and gives them to the process; `INFISICAL_DISABLE=1` starts the container on its own environment. `run-app.sh` then starts the server on PostgreSQL, or on a SQLite file when `NUXT_DATABASE_URL` is missing or `NUXT_DATABASE_DRIVER=sqlite`. With the credentials of the bucket, it restores the SQLite file on an empty volume and replicates it with Litestream.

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

Choose a plan of at least 10 connections: a container opens up to 5, and two run together during a deployment. In the dashboard of the database, under Settings, Internet Access, enable "Force TLS connections".

### Create the bucket

The defaults of the app are those of Scaleway Object Storage in `fr-par`; set `NUXT_FROZEN_S3_ENDPOINT` and `NUXT_FROZEN_S3_REGION` for another provider.

1. Create a private bucket for the instances of this organisation alone, since the keys of the images and of the bundles name no instance. The server reads the objects and serves them itself ([0015](decisions/0015-private-bucket-served-by-the-application.md)).
2. Create an IAM application with an API key, and a policy on the project of the bucket with `ObjectStorageObjectsRead`, `ObjectStorageObjectsWrite` and `ObjectStorageBucketsRead`.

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

The single quotes keep `$` for Scalingo, which replaces the name with the address of the addon. `NODE_EXTRA_CA_CERTS` names the authority that signs the certificate of the database.

Set the credentials of the OAuth app and of the bucket, `NUXT_OWNER_LOGINS` and the optional variables of `.env.example` in the Environment tab, or with `sc env-set --file <file>` from a file outside the repository. Each address of `NUXT_PUBLIC_DECKS_URL` and `NUXT_STUDIO_URL` is a domain of the app. Leave the canonical domain unset, since Scalingo would redirect the deck address to it.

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
2. Give the bucket a policy that lets everyone read its objects without listing them, and lets the key of the build write those three folders without deleting. A bucket that has a policy refuses every action it does not allow, the owner's included.
3. Add a CORS rule that allows `GET` and `HEAD` from the addresses of the studio and of the decks.
4. Set the variables, then deploy at once, since the build and the server both read the address:

```sh
sc env-set \
  NUXT_APP_CDN_URL=https://<app>-static.s3.fr-par.scw.cloud/ \
  NUXT_STATIC_S3_BUCKET=<app>-static \
  NUXT_STATIC_S3_ACCESS_KEY_ID=<key id> \
  NUXT_STATIC_S3_SECRET_ACCESS_KEY=<secret key>
```

The build fails when a file cannot be written, and the server does not start when the bucket lacks the files of its build. `mise run measure:visit` counts the requests that reach the container and those that fail. To go back, remove `NUXT_APP_CDN_URL` and deploy.

The files of a published bundle go to this bucket too, with a publication key ([0025](decisions/0025-published-bundle-files-under-a-secret-path.md)). Create an IAM application for it, with `ObjectStorageObjectsRead` and `ObjectStorageObjectsWrite` on the projects of the two buckets, and let it write, delete and list `frozen/*` in the policy of the static bucket. The container never publishes: keep this key in Infisical, as `STATIC_PUBLISH_S3_ACCESS_KEY_ID` and `STATIC_PUBLISH_S3_SECRET_ACCESS_KEY`.

### Check the instance

- `sc logs --lines 200` shows `Listening on` and the data migrations that ran.
- `/api/auth/providers` lists the providers that have credentials.
- An account of `NUXT_OWNER_LOGINS` signs in and sees the owner menu.
- A change typed in the editor of one browser appears in another one.
- An image uploaded in a deck is still there after `sc restart`.

## Database

### Migrations and checks at boot

The server applies the pending migrations at boot, in one transaction, and holds the requests until they end. It refuses to start:

- under a role that is a superuser or `BYPASSRLS`;
- on a table of a space whose row security is not enabled and forced;
- without the space addresses, on a database that does not hold exactly one space.

During a deployment, the previous version still serves for up to 30 seconds on the migrated schema. A migration that removes what that version uses therefore ships in a version of its own ([0044](decisions/0044-a-migration-that-removes-ships-in-its-own-version.md)). The server refuses to apply it in the same start as the migration before it, and names both: deploy each version in turn.

A migration that fails or is refused leaves the instance without a server. Deploy the previous version again: it starts on the schema it knows.

### Export the database

The row security applies to an export too. Name the space in `PGOPTIONS`; without it, the file holds no deck:

```sh
PGOPTIONS="-c vignettes.space=1" pg_dump --enable-row-security \
  --clean --if-exists --format c --no-owner --no-privileges --no-comments \
  --dbname "$SCALINGO_POSTGRESQL_URL" --file dump.pgsql
```

Before you rely on a backup, restore it into an empty database and count its decks, in the space too: `PGOPTIONS="-c vignettes.space=1" psql <address> -c 'select count(*) from decks'`.

### Give the instance an owner again

The accounts of `NUXT_OWNER_LOGINS` are owners of the first space, and without that variable the first account that signs in. An instance has no owner when none of these accounts can sign in, or when the first one used a Google address that Google had not verified. Open the console of the database, with `sc pgsql-console` on Scalingo, and make an account an owner:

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

The tasks `space:*` and `account:*` administer the instance from its database: they add, rename, limit and suspend a space, let it publish, and suspend or delete an account. `mise tasks` describes each one, and [access.md](access.md) what it changes for the people.

## Content

The database holds every deck: its draft, its published versions and the one that readers see. The content directory, `presentations/` by default (`NUXT_CONTENT_DIR`), holds what an instance keeps in files, often in a repository of its own that git ignores here:

- `<slug>.md`, decks to import, with `registry.yml` for their aliases;
- `themes/<name>/`, the themes of the organisation;
- `assets/images/`, `assets/backgrounds/` and `assets/pictograms/`, served under `/images`, `/backgrounds` and `/pictograms`.

An author sends a deck with its images with [the command line](../packages/cli/README.md). `mise run content:import` imports the decks of the directory into the local database, and the tasks below serve the person who runs a deployed instance. Without `--apply`, they print what they would do. `--staging` targets the staging instance, for every task but `assets:push`.

```sh
mise run content:push -- <slug>[,<slug>] --apply # publish decks of the directory on the instance
mise run content:pull -- <slug>[,<slug>] --apply # copy their published version into the local database
mise run theme:push -- <name>[,<name>] --apply   # publish themes, which the instance reads within a minute
mise run assets:push -- --apply                  # publish the assets of the directory
mise run theme:rename -- <from> <to> --apply     # rename a theme in every version, draft and snapshot
```

`content:push` creates a deck in the folder of its `project` key, or of `--folder <path>`, and the folder must exist. A deck that exists keeps its status, its password and its folder. Its draft takes the new text when it held the text of the replaced version, and stays as it is when it holds changes not published.

## Publish a frozen bundle

A frozen deck is served from a static bundle, under the same access rules as a live one, and keeps its address once its maintenance ends. Freezing takes two gestures ([0027](decisions/0027-freezing-a-deck-in-two-gestures.md)).

First, the person who runs the instance builds and publishes the bundle, from an up-to-date checkout of `main`, whose themes and assets the bundle uses:

```sh
MISE_ENV=<env> mise run freeze -- --pull <slug>
```

`--storybook <dir>` embeds the built Storybook of a deck that shows stories; `mise tasks info freeze` lists the other flags. Before it builds, the task checks the publication key, the published version, the alias, the theme and the images of the deck. It refuses a bundle whose name another deck or another text holds in the bucket, which `--replace` overwrites. One build runs at a time in a checkout, since it replaces `.output/`.

When the upload fails, the task prints the `freeze:push` command that sends the built bundle again. With `--revoke`, that command also removes the files of the previous publication, for a person who loses access to the deck.

Then an owner or an editor freezes the deck, from its menu in the studio or with the command the task prints:

```sh
npx vignettes freeze <slug> --bundle <bundle> --instance <address>
```

The instance refuses the freeze when the bundle holds another text than the published version.
