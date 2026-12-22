#!/bin/sh
# App runner (receives the Infisical-injected environment from the entrypoint).
# NUXT_DATABASE_DRIVER names the database: `postgres`, the server of
# NUXT_DATABASE_URL, or `sqlite`. Without it, the app runs on PostgreSQL when
# NUXT_DATABASE_URL is set, on SQLite otherwise.
# On SQLite, with bucket credentials, it restores the database if the volume is
# empty, then runs under Litestream replication; without them, plain start.
set -e

case "${NUXT_DATABASE_DRIVER:-}" in
  '' | postgres | sqlite) ;;
  *)
    echo "[run-app] NUXT_DATABASE_DRIVER accepte « postgres », « sqlite » ou aucune valeur : arrêt." >&2
    exit 1
    ;;
esac

if [ "${NUXT_DATABASE_DRIVER:-}" = postgres ] && [ -z "${NUXT_DATABASE_URL:-}" ]; then
  echo "[run-app] NUXT_DATABASE_DRIVER=postgres sans NUXT_DATABASE_URL : arrêt, l'app s'ouvrirait sur une autre base." >&2
  exit 1
fi

if [ "${NUXT_DATABASE_DRIVER:-}" != sqlite ] && [ -n "${NUXT_DATABASE_URL:-}" ]; then
  echo "[run-app] Base PostgreSQL (NUXT_DATABASE_URL)."
  exec node .output/server/index.mjs
fi

export NUXT_DATABASE_DRIVER=sqlite
DB_PATH="${NUXT_DB_PATH:-/app/.data/slides.db}"
export NUXT_DB_PATH="$DB_PATH"

if [ -z "${NUXT_FROZEN_S3_ACCESS_KEY_ID:-}" ] || [ -z "${NUXT_FROZEN_S3_SECRET_ACCESS_KEY:-}" ]; then
  echo "[run-app] Pas de credentials bucket — démarrage sans réplication."
  exec node .output/server/index.mjs
fi

if [ -z "${NUXT_FROZEN_S3_BUCKET:-}" ]; then
  echo "[run-app] Credentials bucket présents mais NUXT_FROZEN_S3_BUCKET vide : arrêt, la base ne serait ni restaurée ni répliquée." >&2
  exit 1
fi

# Same defaults as the server code.
export NUXT_FROZEN_S3_ENDPOINT="${NUXT_FROZEN_S3_ENDPOINT:-https://s3.fr-par.scw.cloud}"
export NUXT_FROZEN_S3_REGION="${NUXT_FROZEN_S3_REGION:-fr-par}"

echo "[run-app] Restore Litestream si base absente…"
litestream restore -if-db-not-exists -if-replica-exists -config /etc/litestream.yml "$DB_PATH"

echo "[run-app] Démarrage sous réplication Litestream."
exec litestream replicate -config /etc/litestream.yml -exec "node .output/server/index.mjs"
