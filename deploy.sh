#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
CURRENT_DIR="$(pwd -P)"

if [[ "$CURRENT_DIR" != "$SCRIPT_DIR" ]]; then
  printf 'Run deploy.sh from the repository root: %s\n' "$SCRIPT_DIR" >&2
  exit 1
fi

if [[ ! -f "$CURRENT_DIR/package.json" || ! -f "$CURRENT_DIR/deploy.sh" ]]; then
  printf 'Current directory does not look like the alan-bot-service repository root: %s\n' "$CURRENT_DIR" >&2
  exit 1
fi

ALAN_ROOT="$CURRENT_DIR"

SERVER="${SERVER:-usa-ny}"
REMOTE_BASE_DIR="${REMOTE_BASE_DIR:-/root/p}"
REMOTE_DIRNAME="${REMOTE_DIRNAME:-alan-bot-service}"
REMOTE_DIR="${REMOTE_DIR:-$REMOTE_BASE_DIR/$REMOTE_DIRNAME}"
LOCAL_ENV_FILE="${LOCAL_ENV_FILE:-$ALAN_ROOT/.env.server}"
REMOTE_ENV_FILE="${REMOTE_ENV_FILE:-$REMOTE_DIR/.env.server}"
ALAN_SERVICE_NAME="${ALAN_SERVICE_NAME:-alan-bot}"
ALAN_PORT="${ALAN_PORT:-7090}"
ALLOW_DIRTY="${ALLOW_DIRTY:-0}"
SYNC_ENV="${SYNC_ENV:-0}"
MIGRATION_TABLE="${MIGRATION_TABLE:-public.deploy_migrations_alan_bot_service}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() { echo -e "${GREEN}[alan deploy]${NC} $1"; }
warn() { echo -e "${YELLOW}[warn]${NC} $1"; }
err() { echo -e "${RED}[error]${NC} $1" >&2; exit 1; }

usage() {
  cat <<EOF
Usage: $0 [command]

Commands:
  --alan          Sync code, use remote .env.server, install, build, apply pending SQL migrations, restart service
  --sync          Sync code only
  --env           Full-overwrite remote .env.server from LOCAL_ENV_FILE (dangerous; prefer selective key sync)
  --install-systemd  Install systemd unit to /etc/systemd/system.
                    Picks deploy/\${ALAN_SERVICE_NAME}.service when present
                    (e.g. deploy/clawti-alan-bot.service which reads .env.clawti),
                    otherwise falls back to deploy/alan-bot.service (.env.server).
  --migrate-alan  Apply alan SQL migrations that have not yet been executed
  --status        Show systemd status, port 7090, and health endpoints
  --logs          Tail systemd logs
  --help          Show this help

Environment overrides:
  SERVER, REMOTE_BASE_DIR, REMOTE_DIR, REMOTE_DIRNAME
  LOCAL_ENV_FILE, REMOTE_ENV_FILE
  ALAN_SERVICE_NAME, ALAN_PORT
  ALLOW_DIRTY=1
  SYNC_ENV=1                    Also full-overwrite REMOTE_ENV_FILE from LOCAL_ENV_FILE during deploy commands
  MIGRATION_TABLE=public.deploy_migrations_alan_bot_service
EOF
}

require_command() {
  local cmd="$1"
  command -v "$cmd" >/dev/null 2>&1 || err "Required command not found: $cmd"
}

ensure_remote_dir() {
  ssh "$SERVER" "mkdir -p '$REMOTE_DIR'"
}

ensure_git_ready() {
  require_command git

  local branch commit dirty
  branch="$(git -C "$ALAN_ROOT" rev-parse --abbrev-ref HEAD)"
  commit="$(git -C "$ALAN_ROOT" rev-parse --short HEAD)"
  dirty="$(git -C "$ALAN_ROOT" status --porcelain)"

  log "Preparing deploy from ${branch}@${commit}"

  if [[ -n "$dirty" && "$ALLOW_DIRTY" != "1" ]]; then
    err "Local worktree is dirty. Commit/stash first or rerun with ALLOW_DIRTY=1."
  fi
}

sync_env_file() {
  if [[ ! -f "$LOCAL_ENV_FILE" ]]; then
    warn "Local env file not found: $LOCAL_ENV_FILE"
    return
  fi

  warn "Full env sync will overwrite $REMOTE_ENV_FILE. Prefer soulvai2/scripts/sync-remote-env-keys.ts for selective updates."

  ensure_remote_dir

  local backup_suffix
  backup_suffix="$(date +%Y%m%d%H%M%S)"

  ssh "$SERVER" "if [ -f '$REMOTE_ENV_FILE' ]; then cp '$REMOTE_ENV_FILE' '$REMOTE_ENV_FILE.bak.$backup_suffix'; fi"
  rsync -az "$LOCAL_ENV_FILE" "$SERVER:$REMOTE_ENV_FILE"
  ssh "$SERVER" "chmod 600 '$REMOTE_ENV_FILE'"

  log "Synced env file to $REMOTE_ENV_FILE"
}

maybe_sync_env_file() {
  if [[ "$SYNC_ENV" == "1" ]]; then
    sync_env_file
    return
  fi

  log "Skipping env sync; reusing remote env file at $REMOTE_ENV_FILE"
}

sync_code() {
  require_command rsync
  ensure_remote_dir

  log "Syncing alan-bot-service code to $SERVER:$REMOTE_DIR"
  rsync -az --delete \
    --exclude '.git' \
    --exclude '.github' \
    --exclude 'node_modules' \
    --exclude 'dist' \
    --exclude '.env*' \
    --exclude '.worktrees' \
    --exclude '.codex' \
    --exclude '.claude' \
    --exclude '.serena' \
    --exclude '.vscode' \
    --exclude '.cursor' \
    --exclude '.agents' \
    --exclude '.codebuddy' \
    --exclude '.commandcode' \
    --exclude '.continue' \
    --exclude '.crush' \
    --exclude '.factory' \
    --exclude '.goose' \
    --exclude '.junie' \
    --exclude '.kilocode' \
    --exclude '.kode' \
    --exclude '.mcpjam' \
    --exclude '.mux' \
    --exclude '.neovate' \
    --exclude '.openhands' \
    --exclude '.pi' \
    --exclude '.pochi' \
    --exclude '.qoder' \
    --exclude '.qwen' \
    --exclude '.roo' \
    --exclude '.trae' \
    --exclude '.windsurf' \
    --exclude '.zencoder' \
    --exclude 'coverage' \
    --exclude 'test-workspace/manual-run' \
    "$ALAN_ROOT/" "$SERVER:$REMOTE_DIR/"
}

install_dependencies() {
  log "Installing alan-bot-service dependencies"
  ssh "$SERVER" bash -s -- "$REMOTE_DIR" <<'REMOTE'
set -euo pipefail
remote_dir="$1"
cd "$remote_dir"
npm ci
REMOTE
}

build_service() {
  log "Building alan-bot-service"
  ssh "$SERVER" bash -s -- "$REMOTE_DIR" <<'REMOTE'
set -euo pipefail
remote_dir="$1"
cd "$remote_dir"
npm run build
REMOTE
}

install_systemd_unit() {
  log "Installing systemd unit $ALAN_SERVICE_NAME.service"
  ssh "$SERVER" bash -s -- "$REMOTE_DIR" "$ALAN_SERVICE_NAME" <<'REMOTE'
set -euo pipefail
remote_dir="$1"
service_name="$2"

# Prefer a service-specific template (e.g. deploy/clawti-alan-bot.service)
# so each flavor carries its own EnvironmentFile, and fall back to the
# historical default only for the vanilla alan-bot soulvai service.
specific_unit="$remote_dir/deploy/${service_name}.service"
default_unit="$remote_dir/deploy/alan-bot.service"

if [[ -f "$specific_unit" ]]; then
  source_unit="$specific_unit"
elif [[ -f "$default_unit" ]]; then
  source_unit="$default_unit"
else
  echo "missing systemd template: tried $specific_unit and $default_unit" >&2
  exit 1
fi

target_unit="/etc/systemd/system/${service_name}.service"
echo "using template: $source_unit"
cp "$source_unit" "$target_unit"
systemctl daemon-reload
systemctl enable "$service_name"
echo "installed $target_unit"
REMOTE
}

apply_pending_migrations() {
  log "Applying pending alan SQL migrations"
  ssh "$SERVER" bash -s -- "$REMOTE_DIR" "$REMOTE_ENV_FILE" "$MIGRATION_TABLE" <<'REMOTE'
set -euo pipefail
remote_dir="$1"
env_file="$2"
migration_table="$3"
"$remote_dir/scripts/apply-pg-migrations.sh" \
  --env-file "$env_file" \
  --migration-table "$migration_table" \
  --migrations-dir "$remote_dir/migrations"
REMOTE
}

restart_service() {
  log "Restarting systemd service $ALAN_SERVICE_NAME"
  ssh "$SERVER" bash -s -- "$ALAN_SERVICE_NAME" <<'REMOTE'
set -euo pipefail
service_name="$1"

if ! systemctl cat "$service_name" >/dev/null 2>&1; then
  echo "systemd service ${service_name}.service not found" >&2
  exit 1
fi

systemctl daemon-reload
systemctl restart "$service_name"
systemctl is-active "$service_name"
REMOTE
}

healthcheck() {
  log "Checking alan health on port $ALAN_PORT"
  ssh "$SERVER" bash -s -- "$ALAN_PORT" <<'REMOTE'
set -euo pipefail
alan_port="$1"

curl -fsS "http://127.0.0.1:${alan_port}/health" >/dev/null
if ! curl -fsS "http://127.0.0.1:${alan_port}/soulvai2/health" >/dev/null; then
  curl -fsS "http://127.0.0.1:${alan_port}/clawti/health" >/dev/null
fi
curl -fsS "http://127.0.0.1:${alan_port}/api/v1/health" >/dev/null

echo "alan: healthy on ${alan_port}"
REMOTE
}

deploy_alan() {
  ensure_git_ready
  sync_code
  maybe_sync_env_file
  install_dependencies
  build_service
  apply_pending_migrations
  restart_service
  healthcheck
}

status() {
  log "Checking alan status"
  ssh "$SERVER" bash -s -- "$ALAN_SERVICE_NAME" "$ALAN_PORT" "$REMOTE_DIR" <<'REMOTE'
set -euo pipefail
service_name="$1"
alan_port="$2"
remote_dir="$3"

echo "=== alan working tree ==="
if [[ -d "$remote_dir/.git" ]]; then
  git -C "$remote_dir" status --short --branch || true
else
  echo "not a git checkout (rsync deploy)"
fi

echo
echo "=== systemd ==="
systemctl status "$service_name" --no-pager --lines 10 || true

echo
echo "=== port ==="
ss -tlnp | grep -E ":${alan_port}\\b" || true

echo
echo "=== health ==="
curl -s -o /dev/null -w "/health: HTTP %{http_code}\n" "http://127.0.0.1:${alan_port}/health"
curl -s -o /dev/null -w "/soulvai2/health: HTTP %{http_code}\n" "http://127.0.0.1:${alan_port}/soulvai2/health"
curl -s -o /dev/null -w "/clawti/health: HTTP %{http_code}\n" "http://127.0.0.1:${alan_port}/clawti/health"
curl -s -o /dev/null -w "/api/v1/health: HTTP %{http_code}\n" "http://127.0.0.1:${alan_port}/api/v1/health"
REMOTE
}

logs() {
  ssh "$SERVER" "journalctl -u '$ALAN_SERVICE_NAME' --no-pager -n 100 -f"
}

case "${1:---help}" in
  --alan)
    deploy_alan
    ;;
  --sync)
    ensure_git_ready
    sync_code
    ;;
  --env)
    sync_env_file
    ;;
  --install-systemd)
    ensure_git_ready
    sync_code
    install_systemd_unit
    ;;
  --migrate-alan)
    apply_pending_migrations
    ;;
  --status)
    status
    ;;
  --logs)
    logs
    ;;
  --help|-h)
    usage
    ;;
  *)
    usage
    exit 1
    ;;
esac
