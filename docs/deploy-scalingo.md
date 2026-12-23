# Deploy on Scalingo

A Scalingo instance runs one tenant. The [Node.js buildpack](https://github.com/Scalingo/nodejs-buildpack) installs the dependencies with the pnpm version of `packageManager` and runs the `scalingo-postbuild` script of `package.json` ([Node.js](https://doc.scalingo.com/languages/nodejs/start)), which calls `build:server`: the Nitro server with the `node_server` preset and a 4 GB heap (the build container has 8 GB, [deployment limits](https://doc.scalingo.com/platform/deployment/limits)). The `web` process of the `Procfile` starts `.output/server/index.mjs` on `$PORT` ([Procfile](https://doc.scalingo.com/platform/app/procfile)). The app runs on the PostgreSQL addon and keeps its files in an S3 bucket: uploaded media, published themes and frozen bundles.

At boot, the server applies the migrations under a PostgreSQL advisory lock and holds the requests until they end, so the new container of a deployment migrates while the old one still serves.

The commands below take the application name from a shell variable, and `sc` runs the Scalingo CLI on that application in the `osc-fr1` region:

```sh
APP=<app>
sc() { scalingo --region osc-fr1 --app "$APP" "$@"; }
```

## Create the application and its database

```sh
scalingo --region osc-fr1 create "$APP"
sc addons-plans postgresql
sc addons-add postgresql <plan>
```

Choose a plan that accepts at least 10 connections: each container opens up to 5, and two containers run together during a deployment.

In the database dashboard, under Settings, Internet Access, enable "Force TLS connections" ([connecting](https://doc.scalingo.com/databases/postgresql/shared-resources/getting-started/connecting)).

## Create the bucket

The example uses Scaleway Object Storage, whose endpoint and region (`https://s3.fr-par.scw.cloud`, `fr-par`) are the defaults of the app.

1. Create a private bucket in `fr-par`, for the instances of this organisation alone ([0009](decisions/0009-one-instance-per-organisation.md)): the keys of the uploaded media and of the frozen bundles carry no prefix of instance. The app reads the objects with its keys and serves them itself under `/media`, `/themes` and `/frozen`.
2. Create an IAM application with an API key, and give it a policy on the project of the bucket with the permission sets `ObjectStorageObjectsRead`, `ObjectStorageObjectsWrite` and `ObjectStorageBucketsRead` ([permission sets](https://www.scaleway.com/en/docs/iam/reference-content/permission-sets/)).

## Serve the app files from a static bucket

The Scalingo router queues at most 50 requests per web container and answers 503 beyond, and a first visit asks for more files at once. An instance whose pages fail that way serves its app files, the files of `_nuxt/`, `_fonts/` and `themes/dsfr/fonts/`, from a second, public bucket ([0024](decisions/0024-app-files-from-a-static-bucket.md)).

1. Create a bucket in `fr-par`, for example `<app>-static`.
2. Create an IAM application with an API key for the build.
3. Give the bucket a policy that lets everyone read its objects, without listing them, and lets the key of the build write `_nuxt/*`, `_fonts/*` and `themes/dsfr/fonts/*`, without deleting ([bucket policies](https://www.scaleway.com/en/docs/object-storage/access-control/bucket-policies/)). A bucket that has a policy refuses every action the policy does not allow, the owner's included.
4. Give the bucket a CORS rule that allows `GET` and `HEAD` from the addresses of the studio and of the decks: the pages load their modules from it in CORS mode ([CORS](https://www.scaleway.com/en/docs/object-storage/access-control/cors/)).
5. Set the variables and deploy at once, since Nuxt reads `NUXT_APP_CDN_URL` at build time and at run time:

```sh
sc env-set \
  NUXT_APP_CDN_URL=https://<app>-static.s3.fr-par.scw.cloud/ \
  NUXT_STATIC_S3_BUCKET=<app>-static \
  NUXT_STATIC_S3_ACCESS_KEY_ID=<key id> \
  NUXT_STATIC_S3_SECRET_ACCESS_KEY=<secret key>
```

The build then writes the app files to the bucket and fails when a write fails. The `web` process runs `scripts/static-check.ts` before the server: a bucket that answers 403 or 404 for the manifest of the build stops the start. After the deployment, `mise run measure:visit -- https://<studio>/login https://<decks>/slides/<slug> --static https://<app>-static.s3.fr-par.scw.cloud/` counts the requests that reach the container and those that fail, and checks that the bucket refuses its listing.

To serve the app files from the container again, remove `NUXT_APP_CDN_URL` and deploy: a restart keeps the address the build holds.

### Create the publication key

A published bundle page loads its files from the static bucket, under a secret path ([0025](decisions/0025-published-bundle-files-under-a-secret-path.md)). The files go there with a publication key: create an IAM application with an API key for publishing, with `ObjectStorageObjectsRead` and `ObjectStorageObjectsWrite` on the project of each bucket, and add to the policy of the static bucket a statement that lets it write, delete and list `frozen/*`. Keep its key out of the instance, since the container never publishes, and store it in Infisical, in the `prod` environment, under a folder of the instance, as `STATIC_PUBLISH_S3_ACCESS_KEY_ID` and `STATIC_PUBLISH_S3_SECRET_ACCESS_KEY`.

## Create the GitHub OAuth app

In GitHub, under Settings, Developer settings, OAuth Apps, create an app with the homepage `https://<app>.osc-fr1.scalingo.io` and the authorization callback URL `https://<app>.osc-fr1.scalingo.io/auth/github`. With a custom domain, both use that domain. Generate a client secret.

## Set the variables

```sh
sc env-set \
  'NUXT_DATABASE_URL=$SCALINGO_POSTGRESQL_URL' \
  NUXT_DATABASE_DRIVER=postgres \
  NODE_EXTRA_CA_CERTS=/usr/share/ca-certificates/Scalingo/scalingo-database.pem \
  NUXT_TRUSTED_PROXY_HOPS=1 \
  NUXT_SESSION_PASSWORD="$(node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))")" \
  NUXT_CONTENT_TOKEN="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))")"
```

`NUXT_DATABASE_URL` references the addon URL, as the [environment](https://doc.scalingo.com/platform/app/environment) page describes; the single quotes keep `$` for Scalingo. `NUXT_DATABASE_DRIVER=postgres` stops the start when that URL is missing: the instance would otherwise run on PGlite on the container's disk, which Scalingo empties at each restart. node-postgres treats the `sslmode=prefer` of the URL as `verify-full`. To verify the certificate, Node needs the Scalingo database authority, which `NODE_EXTRA_CA_CERTS` adds from the path that the [Symfony page](https://doc.scalingo.com/languages/php/symfony) gives. `NUXT_TRUSTED_PROXY_HOPS=1` counts the router as one proxy, which adds the client address to `X-Forwarded-For` ([routing](https://doc.scalingo.com/platform/internals/routing)): the rate limit of the deck passwords counts by that address.

Then set the other variables in the Environment tab of the dashboard, or with `sc env-set --file <file>` from a file kept outside the repository:

- `NUXT_OAUTH_GITHUB_CLIENT_ID`, `NUXT_OAUTH_GITHUB_CLIENT_SECRET`: the OAuth app.
- `NUXT_OWNER_LOGINS`, `NUXT_EDITOR_LOGINS`: the GitHub handles of the owners and of the editors, separated by commas.
- `NUXT_FROZEN_S3_BUCKET`, `NUXT_FROZEN_S3_ACCESS_KEY_ID`, `NUXT_FROZEN_S3_SECRET_ACCESS_KEY`: the bucket and its API key. Add `NUXT_FROZEN_S3_ENDPOINT` and `NUXT_FROZEN_S3_REGION` for a provider other than Scaleway `fr-par`.
- `NUXT_PUBLIC_DEFAULT_THEME`: the theme of a deck that declares none, `dsfr` by default.
- `NUXT_PUBLIC_HELP_URL=<address of the documentation>`: the « Documentation » link, the address of the documentation on a copy of the Vignettes documentation site, `https://vignettes.io/{lang}/docs` by default. The studio replaces `{lang}` with the language of its interface, `fr` or `en`; an address without `{lang}`, such as `https://vignettes.io/fr/docs`, keeps one language. The editor adds the paths of the pages of the documentation. With the space addresses, the login page links to the home page of that site, the address without its last `/docs`.
- `NUXT_PUBLIC_FEEDBACK_URL`: the « Envoyer un retour » link, for example the address of a Tchap room.
- `NUXT_PUBLIC_INSTANCE_NAME`: the name of the instance, after « Vignettes » in the header of the home page, in the page titles and in the link previews. With `NUXT_SPACE_ADDRESSES`, the header of a space shows the title of the space in place of both.
- `NUXT_PUBLIC_UI_THEME`: the interface theme of the instance, `vignettes` (default), `dsfr` or `lasuite`.
- `NUXT_PUBLIC_UMAMI_HOST`, `NUXT_PUBLIC_UMAMI_STUDIO_WEBSITE_ID`, `NUXT_PUBLIC_UMAMI_DECKS_WEBSITE_ID`: the Umami service of the instance. Set them to count page views and the events of the studio.
- `NUXT_PUBLIC_ERROR_TRACKING_DSN`, `NUXT_PUBLIC_ERROR_TRACKING_ENVIRONMENT`: the DSN of the GlitchTip project of the instance and the name of its environment. Set the DSN to report errors.
- `NUXT_PUBLIC_ERROR_TRACKING_TRACES_SAMPLE_RATE`: the share of the API requests whose trace the server sends to GlitchTip, from 0 to 1, such as `0.1`; empty, it sends none. A trace holds the route template, the status code and the durations of its steps.
- `NUXT_PUBLIC_PRIVACY_CONTACT`: the address people write to about their personal data, on the privacy page, for an instance that sets one of the variables above, and to ask for a space, on the login page and the page of an account without a space, with the space addresses.
- `NUXT_PUBLIC_UMAMI_RETENTION_MONTHS`, `NUXT_PUBLIC_ERROR_TRACKING_RETENTION_DAYS`: the periods the privacy page states for page views and events, in months, and for error reports and traces, in days. Set the periods the services of the instance apply.
- `NUXT_TRIALS`: the features on trial the instance opens, among `TRIAL_FEATURES` of `layers/studio/shared/trials/index.ts`, separated by commas, such as `pptx-export`; empty, it opens none ([0017](decisions/0017-features-on-trial-per-environment.md)).
- `NUXT_PUBLIC_DECKS_URL`, `NUXT_STUDIO_URL`: the addresses of the deck pages and of the studio, which an instance that serves decks to other people sets ([0003](decisions/0003-separate-deck-origin.md), and « Deck origin » in `docs/architecture.md`). The deck address is on another registrable domain than the studio, and both are domains of the app ([custom domains](https://doc.scalingo.com/platform/app/domain)). Leave the canonical domain of the app unset: Scalingo would redirect the deck address to it. The studio redirects any other address, such as `<app>.osc-fr1.scalingo.io`, to `NUXT_STUDIO_URL`.
- `NUXT_PUBLIC_WELCOME`: the sentence under the title of the home page for a visitor without an account, what the instance publishes and for whom.

Scalingo gives a container the variables of the app when it starts it ([environment](https://doc.scalingo.com/platform/app/environment)), and a running container keeps the values it started with. After changing a variable on a running app, restart it so that new containers read the values:

```sh
sc restart
```

## Deploy

With git, from a checkout of the repository ([deploy with git](https://doc.scalingo.com/platform/deployment/deploy-with-git)):

```sh
sc git-setup
git push scalingo main:main
```

Or deploy an archive of a commit with the CLI ([deploy from an archive](https://doc.scalingo.com/platform/deployment/deploy-from-archive)). The archive goes through the Scalingo API, so use it when `git push` stops at the host key of `ssh.osc-fr1.scalingo.com`, whose fingerprint Scalingo does not publish. The archive holds the code in a subdirectory, which `--prefix` creates, and the second argument names the version:

```sh
git archive --format=tar.gz --prefix=vignettes/ -o "${TMPDIR:-/tmp}/vignettes.tar.gz" main
sc deploy "${TMPDIR:-/tmp}/vignettes.tar.gz" "$(git rev-parse --short main)"
```

Or link the GitHub repository, so that each push to `main` deploys:

```sh
scalingo integrations-add github
sc integration-link-create --branch main --auto-deploy https://github.com/ShallowRed/vignettes
```

Then keep one `web` container: the server process keeps the collaboration sessions in its memory ([0004](decisions/0004-one-process-per-instance.md)).

```sh
sc scale web:1
```

## Migrations and checks at boot

Before the schema migrations, the server, `mise run db:migrate` and `mise run db:copy-sqlite` refuse a connection role (`current_user`) that is a superuser or `BYPASSRLS`, a role to which the row security policies of the spaces do not apply ([0040](decisions/0040-the-database-filters-the-rows-of-a-space.md)). After them, the server refuses a table of a space whose row security is not enabled and forced, and a database whose `spaces` table does not hold exactly one row. A refusal stops the server or the task, which prints its reason.

During a deployment, the container of the previous version serves for up to 30 seconds once the new one listens, on the schema that the new one migrates, so a migration keeps the schema that the previous version reads. A migration that removes what the previous version reads ships in its own version, deployed after the one that stops reading it. `MIGRATION_STEPS` of `layers/studio/server/db/migration-steps.ts` lists these migrations: on a database that has recorded a migration, the server refuses to apply one of them in the same start as the migration before it, and stops with a message that names both. Deploy each version in turn on the instance, and wait for the start of one before deploying the next.

The server applies the pending migrations in one drizzle transaction, which a failed migration rolls back, and the new server stops. Scalingo routes the traffic to a new container once it listens on `PORT`, then gives the old containers 30 seconds to stop ([deployment process](https://doc.scalingo.com/platform/deployment/deployment-process)), and the server listens before its migrations end. A failed migration, or a refused one, therefore leaves the instance without a container that serves: deploy the previous version again, with one of the commands of [Deploy](#deploy), and it starts on the schema it reads.

### Export the database

The row security policies hold the role of the application, the one of `$SCALINGO_POSTGRESQL_URL`, in an export too. Under that role, the `pg_dump` command of the [Scalingo page](https://doc.scalingo.com/databases/postgresql/shared-resources/guides/backing-up) fails on the first table of a space, and `--enable-row-security` alone writes a file without error that holds no deck. The export of an instance names its space in `PGOPTIONS`:

```sh
PGOPTIONS="-c vignettes.space=1" pg_dump --enable-row-security \
  --clean --if-exists --format c --no-owner --no-privileges --no-comments \
  --dbname "$SCALINGO_POSTGRESQL_URL" --file dump.pgsql
```

Before you rely on an export or a backup, restore it into an empty database and count its decks, in the space too, since the count is 0 without it: `PGOPTIONS="-c vignettes.space=1" psql <address of the restored database> -c 'select count(*) from decks'`.

### Give the instance an owner again

Without `NUXT_OWNER_LOGINS`, the first account of a new instance becomes an owner of its first space in the transaction that creates it. An instance has no owner when that account signed in with a Google address that Google had not verified, or when no account of `NUXT_OWNER_LOGINS` can sign in: the accounts created then, apart from those of `NUXT_EDITOR_LOGINS`, are `viewer`, or, with `NUXT_SPACE_ADDRESSES`, members of no space. Open the console of the database with `scalingo --app <app> pgsql-console`, then make the account of a login an owner of the first space, whether it is a member of it or not:

```sql
begin;
select set_config('vignettes.space', '1', true);
insert into space_members (space_id, user_id, role)
  select 1, id, 'owner' from users where login = '<login>'
  on conflict (space_id, user_id) do update set role = 'owner';
commit;
```

The console answers `INSERT 0 1`, and `INSERT 0 0` when no account has this login. The server reads the role from the membership at every request, so the account is owner at its next request.

## Publish themes and decks

The tasks of this section and of [Publish a frozen bundle](#publish-a-frozen-bundle) run from a checkout of the repository, on the settings of one instance, which a [mise environment](https://mise.jdx.dev/configuration/environments.html) gives them: `MISE_ENV=<env>` loads `mise.<env>.local.toml`, which git ignores. Its variables replace those of `mise.local.toml` and of the shell, and the other variables of `mise.local.toml` still apply, so the file sets each setting of the instance:

```toml
# mise.<env>.local.toml
[env]
INFISICAL_DISABLE = "1"
VIGNETTES_REMOTE = "https://<app>.osc-fr1.scalingo.io"
NUXT_PUBLIC_DEFAULT_THEME = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_PUBLIC_DEFAULT_THEME') }}"
NUXT_CONTENT_TOKEN = { value = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_CONTENT_TOKEN') }}", redact = true }
NUXT_FROZEN_S3_BUCKET = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_FROZEN_S3_BUCKET') }}"
NUXT_FROZEN_S3_ACCESS_KEY_ID = { value = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_FROZEN_S3_ACCESS_KEY_ID') }}", redact = true }
NUXT_FROZEN_S3_SECRET_ACCESS_KEY = { value = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_FROZEN_S3_SECRET_ACCESS_KEY') }}", redact = true }
NUXT_STATIC_S3_BUCKET = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_STATIC_S3_BUCKET') }}"
NUXT_APP_CDN_URL = "{{ exec(command='scalingo --region osc-fr1 --app <app> env-get NUXT_APP_CDN_URL') }}"
STATIC_PUBLISH_S3_ACCESS_KEY_ID = { value = "{{ exec(command='infisical secrets get STATIC_PUBLISH_S3_ACCESS_KEY_ID --env=prod --path=<folder> --plain') }}", redact = true }
STATIC_PUBLISH_S3_SECRET_ACCESS_KEY = { value = "{{ exec(command='infisical secrets get STATIC_PUBLISH_S3_SECRET_ACCESS_KEY --env=prod --path=<folder> --plain') }}", redact = true }
```

Each `exec` reads a setting where the instance reads it, with the Scalingo CLI, and the publication key in its Infisical folder, with the Infisical CLI. mise runs these commands each time it loads the configuration, and writes their output to its cache only for a value that sets `cache_key` or `cache_duration` ([templates](https://mise.jdx.dev/templates.html)): the secrets stay off the disk. `redact = true` prints `[redacted]` for the value of a secret in the output of the tasks. `scalingo env-get` fails on a variable the instance does not set, and mise then stops loading the file: write the value of such a setting in place of its `exec`. An instance that leaves `NUXT_PUBLIC_DEFAULT_THEME` unset gives a deck the theme `dsfr`: write `"dsfr"`. For an instance without a static bucket, write `""` for `NUXT_STATIC_S3_BUCKET` and `NUXT_APP_CDN_URL`, and leave out the two lines of the publication key.

With `INFISICAL_DISABLE = "1"`, `scripts/with-secrets.sh` runs each task on these variables. It refuses a task when `MISE_ENV` is set and `INFISICAL_DISABLE` is not, since Infisical would add the secrets of the production to the settings of the instance.

`theme:push` uploads a tenant theme of the content directory to the bucket, and the instance reads it within a minute:

```sh
MISE_ENV=<env> mise run theme:push -- <theme> --apply
```

`MISE_ENV=<env> mise run assets:push -- --apply` uploads the images of `presentations/assets` that the decks reference.

`content:push` sends deck stubs of the content directory to the instance through its content routes. Without `--apply`, it prints what it would do:

```sh
MISE_ENV=<env> mise run content:push -- <slug>[,<slug>] --apply
```

For a republished deck, the output says `brouillon mis à jour` when its draft held the text of the replaced version and takes the text of the new one, and `brouillon gardé` when its draft holds changes not published, which stay in the editor.

A new deck goes to the folder that the `project` key of its frontmatter names, `folder` or `folder/subfolder`. `--folder <path>` creates it in that folder or subfolder of the instance and sets its `project` key to it. The instance refuses a folder it lacks, which you create in the studio first, and a known deck filed in another folder, which you move from the studio.

## Publish a frozen bundle

A deck is frozen in two gestures ([0027](decisions/0027-freezing-a-deck-in-two-gestures.md)): the person who runs the instance builds and publishes the bundle of its published version, then an account of the owner or editor role freezes the deck on that bundle.

1. Build and publish the bundle, from a checkout of `main` up to date, with the profile of [Publish themes and decks](#publish-themes-and-decks). The bundle renders with the code, the themes and the images of `presentations/assets` of the checkout, and the task prints the commit it builds from. For a deck that embeds Storybook stories, add `--storybook <dir>` with the built Storybook; `mise tasks info freeze` lists the other flags.

```sh
MISE_ENV=<env> mise run freeze -- --pull <slug>
```

The task reads the published version of the deck on the instance with its content token. Before the build, and without writing to a bucket, it refuses an instance with a static bucket and without the publication key, a deck without a published version or without an alias, an alias or a bundle name that is not a slug, a theme or an image of `presentations/assets` that the checkout lacks, and a bundle of the same name that the private bucket holds with another text or for another deck. Such a bundle may be served by another instance that shares the bucket ([0009](decisions/0009-one-instance-per-organisation.md)): `--replace` overwrites it. A task stopped before the upload leaves the buckets as they were, and the same command starts again.

The task builds the bundle in `.frozen/<bundle>/`, where `<bundle>` is the bundle name of the deck or else its alias. The upload writes a pending mark, the bundle to the private bucket, its loaded files to the static bucket, then the mark that names their address; a bundle uploaded halfway is served from the private bucket. When the upload fails, the task prints the command that uploads the built bundle again, with the same profile:

```sh
MISE_ENV=<env> mise run freeze:push -- <bundle>
```

`freeze:push` refuses a bundle built from another instance than the one `VIGNETTES_REMOTE` names. `--revoke` also removes the loaded files of the previous publication, which the tabs open on it still use: run it when a person loses access to the deck.

A build writes `.frozen/<bundle>/` and `.output/` in the checkout, and replaces the `.output/` of a server built there before: run one build at a time per checkout.

2. Freeze the deck on the published bundle, from its menu in the studio or with the command line, by an account of the owner or editor role. The task ends with this command:

```sh
npx vignettes freeze <slug> --bundle <bundle> --instance <address>
```

The instance refuses the freeze when the bundle holds another text than the published version of the deck, and the command prints the reason.

## Check the instance

- `sc logs --lines 200` shows `Listening on` and the data migrations that ran.
- `curl -s https://$APP.osc-fr1.scalingo.io/api/auth/providers` answers `{"github":true,"google":false}`.
- Sign in with GitHub at `/login` with a handle of `NUXT_OWNER_LOGINS`: the header shows the owner menu.
- Open a deck in the editor in two browsers: a change typed in one appears in the other.
- Upload an image in a deck, restart with `sc restart`, and reload the deck: the image is still there.
