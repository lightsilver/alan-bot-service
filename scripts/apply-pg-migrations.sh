#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

ENV_FILE="$REPO_ROOT/.env.server"
MIGRATIONS_DIR="$REPO_ROOT/migrations"
MIGRATION_TABLE="public.deploy_migrations_alan_bot_service"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="$2"
      shift 2
      ;;
    --migrations-dir)
      MIGRATIONS_DIR="$2"
      shift 2
      ;;
    --migration-table)
      MIGRATION_TABLE="$2"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

if [[ ! -f "$ENV_FILE" ]]; then
  echo "missing env file: $ENV_FILE" >&2
  exit 1
fi

if [[ ! -d "$MIGRATIONS_DIR" ]]; then
  echo "missing migrations directory: $MIGRATIONS_DIR" >&2
  exit 1
fi

compute_checksum() {
  local file="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$file" | awk '{print $1}'
    return
  fi
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$file" | awk '{print $1}'
    return
  fi
  echo "Expected sha256sum or shasum to be available for migration checksums" >&2
  exit 1
}

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

DB_URL="${CLAWTI_PG_URL:-${ALAN_PG_URL:-${SOULVAI_PG_URL:-}}}"
if [[ -z "$DB_URL" ]]; then
  echo "Expected CLAWTI_PG_URL or ALAN_PG_URL or SOULVAI_PG_URL in $ENV_FILE" >&2
  exit 1
fi

TARGET_SCHEMA="$(node -e '
const raw = process.argv[1];
const url = new URL(raw);
process.stdout.write(url.searchParams.get("schema") || "public");
' "$DB_URL")"

DB_URL="$(node -e '
const raw = process.argv[1];
const url = new URL(raw);
url.searchParams.delete("schema");
url.searchParams.delete("supa");
if (url.searchParams.get("sslmode") === "no-verify") {
  url.searchParams.set("sslmode", "require");
}
process.stdout.write(url.toString());
' "$DB_URL")"

CREATE_SCHEMA_SQL="$(node -e '
const schema = process.argv[1] || "public";
process.stdout.write(`CREATE SCHEMA IF NOT EXISTS "${schema.replace(/"/g, "\"\"")}";`);
' "$TARGET_SCHEMA")"

psql "$DB_URL" -v ON_ERROR_STOP=1 -c "$CREATE_SCHEMA_SQL"

psql "$DB_URL" -v ON_ERROR_STOP=1 <<SQL
CREATE TABLE IF NOT EXISTS ${MIGRATION_TABLE} (
  filename TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
SQL

find "$MIGRATIONS_DIR" -maxdepth 1 -type f -name '*.sql' | sort | while read -r file; do
  filename="$(basename "$file")"
  checksum="$(compute_checksum "$file")"
  existing_checksum="$(psql "$DB_URL" -Atc "SELECT checksum FROM ${MIGRATION_TABLE} WHERE filename = '${filename}'")"

  if [[ -n "$existing_checksum" ]]; then
    if [[ "$existing_checksum" != "$checksum" ]]; then
      echo "Migration checksum mismatch for $filename" >&2
      exit 1
    fi
    echo "skip $filename"
    continue
  fi

  if [[ "$filename" == "002_soulvai2_private_state_refactor.sql" ]]; then
    legacy_clawti_vibe_agent="$(psql "$DB_URL" -Atc "SELECT to_regclass('clawti.vibe_agent') IS NOT NULL")"
    if [[ "$legacy_clawti_vibe_agent" != "t" ]]; then
      echo "skip $filename (legacy clawti.vibe_agent missing; 003 creates canonical soulvai2 tables)"
      psql "$DB_URL" -v ON_ERROR_STOP=1 -c "INSERT INTO ${MIGRATION_TABLE} (filename, checksum) VALUES ('${filename}', '${checksum}')"
      continue
    fi
  fi

  echo "apply $filename"
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$file"
  psql "$DB_URL" -v ON_ERROR_STOP=1 -c "INSERT INTO ${MIGRATION_TABLE} (filename, checksum) VALUES ('${filename}', '${checksum}')"
done
