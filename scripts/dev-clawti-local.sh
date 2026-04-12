#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
BASE_ENV="${ROOT_DIR}/.env.local"
OVERRIDE_ENV="${ROOT_DIR}/.env.clawti.local"

if [[ ! -f "${BASE_ENV}" ]]; then
  echo "Missing base env file: ${BASE_ENV}" >&2
  exit 1
fi

if [[ ! -f "${OVERRIDE_ENV}" ]]; then
  echo "Missing clawti override env file: ${OVERRIDE_ENV}" >&2
  echo "Copy .env.clawti.local.example to .env.clawti.local and fill local values." >&2
  exit 1
fi

set -a
source "${BASE_ENV}"
source "${OVERRIDE_ENV}"
set +a

if [[ "${ALAN_PORT:-}" != "8090" ]]; then
  echo "Expected ALAN_PORT=8090 for clawti local mode, got: ${ALAN_PORT:-<empty>}" >&2
  exit 1
fi

if [[ "${CLAWTI_PG_URL:-}" != *"schema=clawti"* ]]; then
  echo "Expected CLAWTI_PG_URL to target schema=clawti." >&2
  exit 1
fi

if [[ -z "${CLAWTI_SERVICE_KEY:-}" ]]; then
  echo "Missing CLAWTI_SERVICE_KEY in ${OVERRIDE_ENV}" >&2
  exit 1
fi

cd "${ROOT_DIR}"
echo "[alan-clawti-local] starting on port ${ALAN_PORT}"
exec pnpm dev
