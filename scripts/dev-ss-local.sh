#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
BASE_ENV="${ROOT_DIR}/.env.local"
OVERRIDE_ENV="${ROOT_DIR}/.env.ss.local"

if [[ ! -f "${BASE_ENV}" ]]; then
  echo "Missing base env file: ${BASE_ENV}" >&2
  exit 1
fi

if [[ ! -f "${OVERRIDE_ENV}" ]]; then
  echo "Missing ss override env file: ${OVERRIDE_ENV}" >&2
  echo "Copy .env.ss.local.example to .env.ss.local and fill local values." >&2
  exit 1
fi

set -a
source "${BASE_ENV}"
source "${OVERRIDE_ENV}"
set +a

if [[ "${ALAN_PORT:-}" != "8290" ]]; then
  echo "Expected ALAN_PORT=8290 for ss local mode, got: ${ALAN_PORT:-<empty>}" >&2
  exit 1
fi

if [[ "${SS_PG_URL:-}" != *"schema=ss"* ]]; then
  echo "Expected SS_PG_URL to target schema=ss." >&2
  exit 1
fi

if [[ -z "${SS_SERVICE_KEY:-}" ]]; then
  echo "Missing SS_SERVICE_KEY in ${OVERRIDE_ENV}" >&2
  exit 1
fi

cd "${ROOT_DIR}"
echo "[alan-ss-local] starting on port ${ALAN_PORT}"
exec pnpm dev
